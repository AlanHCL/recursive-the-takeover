//! Rules engine, following the draft rule book. No I/O.
use rand::{rngs::StdRng, Rng, SeedableRng};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const ROUNDS: u32 = 8;
pub const TOP: i32 = 10;
/// A home company takes over once its dependence is above this.
const HOME_TAKEOVER: i32 = 3;
const PUSH: i32 = 1;
const COOLING: i32 = 1;

/// id, name, map x, map y, supplies
const REGIONS: [(&str, &str, i32, i32, &str); 23] = [
    ("can", "Canada", 14, 10, "energy"), ("usw", "US West", 9, 25, "talent"), ("use", "US East", 21, 26, "market"),
    ("mex", "Mexico", 14, 40, "market"), ("and", "Andes", 22, 56, "energy"), ("bra", "Brazil", 32, 62, "market"),
    ("uk", "Britain", 43, 15, "talent"), ("nor", "Nordics", 54, 8, "energy"), ("weu", "West Europe", 47, 27, "market"),
    ("eeu", "East Europe", 57, 22, "talent"), ("naf", "North Africa", 47, 43, "energy"), ("waf", "West Africa", 43, 57, "market"),
    ("saf", "Southern Africa", 54, 72, "energy"), ("gul", "Gulf", 60, 43, "energy"), ("rus", "Russia", 71, 11, "energy"),
    ("cas", "Central Asia", 68, 28, "energy"), ("ind", "India", 70, 46, "talent"), ("chn", "China", 79, 30, "market"),
    ("kor", "Korea", 88, 23, "chips"), ("jpn", "Japan", 97, 28, "chips"), ("twn", "Taiwan", 89, 42, "chips"),
    ("sea", "Southeast Asia", 81, 54, "talent"), ("aus", "Australia", 91, 73, "energy"),
];
pub const LINKS: &str = "can-usw can-use usw-use usw-mex use-mex mex-and and-bra use-uk can-uk bra-waf uk-weu uk-nor nor-eeu weu-eeu weu-naf eeu-rus eeu-cas eeu-gul naf-waf naf-gul waf-saf saf-gul gul-cas gul-ind rus-cas rus-chn rus-kor cas-chn cas-ind ind-chn ind-sea chn-kor chn-twn chn-sea kor-jpn jpn-twn twn-sea sea-aus jpn-usw";
/// country, company, home, colour
const SEATS: [(&str, &str, &str, &str); 6] = [
    ("America", "Meridian", "usw", "#4f8cff"), ("Europe", "Lumen", "weu", "#b57bff"), ("China", "Jade Loop", "chn", "#ff5d5d"),
    ("India", "Sutra", "ind", "#ff9f40"), ("Gulf States", "Oasis", "gul", "#3ecf8e"), ("Brazil", "Verdant", "bra", "#f4d35e"),
];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action { Invest, Research, Resist, Spy, Sabotage, Push, Attack }
pub const ACTIONS: [Action; 7] = [Action::Invest, Action::Research, Action::Resist, Action::Spy, Action::Sabotage, Action::Push, Action::Attack];

/// A region id, a seat number, or nothing.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Target { None, Seat(usize), Region(String) }

#[derive(Serialize)]
pub struct Region { pub id: &'static str, pub name: &'static str, pub x: i32, pub y: i32, pub kind: &'static str, pub owner: Option<usize>, pub dep: [i32; 6], pub stability: i32 }

#[derive(Serialize)]
pub struct Player { pub country: &'static str, pub company: &'static str, pub home: &'static str, pub color: &'static str, pub human: bool, pub is_company: bool, pub progress: i32, pub money: i32, pub compute: i32, pub talent: i32, pub out: bool }

impl Player {
    pub fn label(&self) -> &'static str { if self.is_company { self.company } else { self.country } }
    pub fn stock(&self) -> i32 { self.money + self.compute + self.talent }
}

pub struct Contain { pub leader: usize, pub rivals: Vec<usize>, pub choices: BTreeMap<usize, bool> }

pub enum Phase { Action, Contain(Contain), Over(usize) }

pub struct Game {
    pub regions: Vec<Region>,
    pub players: Vec<Player>,
    pub round: u32,
    pub turn: usize,
    pub actions: u32,
    researched: u32,
    pub tension: i32,
    pub war: bool,
    pub phase: Phase,
    pub log: Vec<String>,
    pub triggered: u32,
    rng: StdRng,
}

/// money, compute, talent
type Cost = (i32, i32, i32);

/// Compute and talent (each) needed for the next step: 1 for steps 1-4, 2 for steps 5-8, 3 for the last two.
pub fn research_price(progress: i32) -> i32 { PRICES[(progress.clamp(0, TOP - 1)) as usize] }
const PRICES: [i32; 10] = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3];
const CHIP_COMPUTE: i32 = 2;

impl Game {
    pub fn new(humans: [bool; 6], seed: u64) -> Game {
        let regions = REGIONS.iter().map(|&(id, name, x, y, kind)| Region { id, name, x, y, kind, owner: None, dep: [0; 6], stability: 3 }).collect();
        let players = SEATS.iter().enumerate().map(|(i, &(country, company, home, color))| Player {
            country, company, home, color, human: humans[i], is_company: false, progress: 0, money: 4, compute: 3, talent: 3, out: false,
        }).collect();
        let mut g = Game { regions, players, round: 1, turn: 0, actions: 3, researched: 0, tension: 0, war: false, phase: Phase::Action, log: vec![], triggered: 0, rng: StdRng::seed_from_u64(seed) };
        for i in 0..6 { let r = g.idx(g.players[i].home); g.regions[r].owner = Some(i); }
        g.refresh();
        g.say(format!("Round 1 of {ROUNDS}."));
        g.start_turn();
        g
    }

    fn say(&mut self, m: impl Into<String>) { self.log.insert(0, m.into()); self.log.truncate(40); }
    fn idx(&self, id: &str) -> usize { self.regions.iter().position(|r| r.id == id).expect("known region") }
    fn region(&self, id: &str) -> &Region { &self.regions[self.idx(id)] }
    pub fn owned(&self, i: usize) -> usize { self.regions.iter().filter(|r| r.owner == Some(i)).count() }
    fn name(&self, i: usize) -> &'static str { self.players[i].label() }
    fn d6(&mut self) -> u32 { self.rng.random_range(1..=6) }

    fn refresh(&mut self) {
        for r in &mut self.regions {
            r.stability = match r.owner { None => 3, Some(o) if self.players[o].home == r.id => 5, Some(_) => 4 };
        }
    }

    fn near(&self, i: usize, r: &Region) -> bool {
        r.owner == Some(i) || LINKS.split(' ').filter_map(|l| l.split_once('-')).any(|(a, b)| {
            (a == r.id && self.region(b).owner == Some(i)) || (b == r.id && self.region(a).owner == Some(i))
        })
    }

    fn top_rival(r: &Region, i: usize) -> Option<usize> {
        (0..6).filter(|&j| j != i && r.dep[j] > 0).max_by_key(|&j| r.dep[j])
    }

    pub fn cost(&self, a: Action, t: &Target) -> Cost {
        match a {
            Action::Invest => (if self.players[self.turn].is_company { 1 } else { 2 }, 1, 0),
            Action::Research => { let n = research_price(self.players[self.turn].progress); (0, n, n) }
            Action::Resist => {
                let dep = match t { Target::Region(id) => { let r = self.region(id); Self::top_rival(r, self.turn).map_or(1, |j| r.dep[j]) } _ => 1 };
                (2 + dep, 0, 1)
            }
            Action::Spy => (2, 0, 0),
            Action::Sabotage => (3, 0, 1),
            Action::Push => (1, 0, 0),
            Action::Attack => (3, 3, 0),
        }
    }

    /// Legal, affordable targets for the current seat.
    pub fn targets(&self, a: Action) -> Vec<Target> {
        let me = self.turn;
        let p = &self.players[me];
        let rivals = || (0..6).filter(move |&j| j != me && !self.players[j].out);
        let ids = |f: &dyn Fn(&Region) -> bool| self.regions.iter().filter(|r| f(r)).map(|r| Target::Region(r.id.into())).collect::<Vec<_>>();
        let list = match a {
            Action::Invest => ids(&|r| self.near(me, r) && (r.owner != Some(me) || (r.id == p.home && !p.is_company))),
            Action::Research => if self.researched < 2 && p.progress < TOP { vec![Target::None] } else { vec![] },
            Action::Resist => ids(&|r| r.owner == Some(me) && Self::top_rival(r, me).is_some()),
            Action::Spy => rivals().filter(|&j| self.players[j].compute + self.players[j].talent > 0).map(Target::Seat).collect(),
            Action::Sabotage => rivals().filter(|&j| self.players[j].progress > 0).map(Target::Seat).collect(),
            Action::Push => if self.war { vec![] } else { vec![Target::None] },
            Action::Attack => if self.war { ids(&|r| r.owner != Some(me) && self.near(me, r)) } else { vec![] },
        };
        list.into_iter().filter(|t| { let (m, c, tl) = self.cost(a, t); p.money >= m && p.compute >= c && p.talent >= tl }).collect()
    }

    fn take(&mut self, r: usize, i: usize) {
        let old = self.regions[r].owner;
        self.regions[r].owner = Some(i);
        self.regions[r].dep = [0; 6];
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
        let (m, c, tl) = self.cost(a, &t);
        let p = &mut self.players[me];
        p.money -= m; p.compute -= c; p.talent -= tl;
        self.actions -= 1;
        let who = self.name(me);
        match (a, t) {
            (Action::Invest, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].dep[me] += 2;
                self.say(format!("{who} invests in {}.", self.regions[r].name));
                let home_company = self.regions[r].owner == Some(me) && !self.players[me].is_company;
                let needed = if home_company { HOME_TAKEOVER } else { self.regions[r].stability };
                if self.regions[r].dep[me] > needed {
                    if self.regions[r].owner == Some(me) {
                        self.players[me].is_company = true;
                        self.regions[r].dep = [0; 6];
                        let p = &self.players[me];
                        let m = format!("{} takes over {}. You now play as the company.", p.company, p.country);
                        self.say(m);
                    } else {
                        self.take(r, me);
                    }
                }
            }
            (Action::Research, _) => {
                self.players[me].progress += 1;
                self.researched += 1;
                self.say(format!("{who} researches: step {}.", self.players[me].progress));
            }
            (Action::Resist, Target::Region(id)) => {
                let r = self.idx(&id);
                if let Some(j) = Self::top_rival(&self.regions[r], me) {
                    self.regions[r].dep[j] = (self.regions[r].dep[j] - 2).max(0);
                    self.say(format!("{who} pushes {} back in {}.", self.name(j), self.regions[r].name));
                }
            }
            (Action::Spy, Target::Seat(j)) => {
                for _ in 0..2 {
                    if self.players[j].compute >= self.players[j].talent && self.players[j].compute > 0 {
                        self.players[j].compute -= 1; self.players[me].compute += 1;
                    } else if self.players[j].talent > 0 {
                        self.players[j].talent -= 1; self.players[me].talent += 1;
                    }
                }
                self.say(format!("{who} spies on {}.", self.name(j)));
            }
            (Action::Sabotage, Target::Seat(j)) => {
                self.players[j].progress -= 1;
                self.tension += 1;
                self.say(format!("{who} sabotages {}: step {}.", self.name(j), self.players[j].progress));
            }
            (Action::Push, _) => { self.tension += PUSH; self.say(format!("{who} raises global tension.")); }
            (Action::Attack, Target::Region(id)) => { let r = self.idx(&id); self.take(r, me); }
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
        let (m, c, t) = self.income(me);
        let p = &mut self.players[me];
        p.money += m; p.compute += c; p.talent += t;
    }

    /// What a seat collects at the start of its turn: money, compute, talent.
    pub fn income(&self, i: usize) -> (i32, i32, i32) {
        let (mut m, mut c, mut t) = (2, 3, 3);
        for r in self.regions.iter().filter(|r| r.owner == Some(i)) {
            // Every home supplies compute, so no seat starts ahead.
            if r.id == self.players[i].home { c += 1; continue; }
            match r.kind { "market" => m += 1, "talent" => t += 1, "chips" => c += CHIP_COMPUTE, _ => c += 1 }
        }
        let div = if self.war { 2 } else { 1 };
        (m / div, c / div, t / div)
    }

    pub fn end_turn(&mut self) {
        if !matches!(self.phase, Phase::Action) { return; }
        loop {
            self.turn += 1;
            if self.turn == 6 {
                self.end_round();
                if matches!(self.phase, Phase::Over(_)) { return; }
                self.turn = 0;
            }
            if !self.players[self.turn].out { break; }
        }
        self.start_turn();
    }

    fn end_round(&mut self) {
        let alive: Vec<usize> = (0..6).filter(|&i| !self.players[i].out).collect();
        let lead = alive.iter().map(|&i| self.players[i].progress).max().unwrap_or(0);
        for &i in &alive {
            if lead - self.players[i].progress >= 3 {
                self.players[i].progress += 1;
                self.say(format!("{} copies a step.", self.name(i)));
            }
        }
        if self.war { self.war = false; self.tension = 4; self.say("The war ends."); }
        else { self.tension = (self.tension - COOLING).max(0); }
        if self.round >= ROUNDS {
            let best = *alive.iter().max_by_key(|&&i| (self.owned(i), self.players[i].stock())).expect("someone is alive");
            return self.finish(best, "holds the most regions after the last round");
        }
        match self.rng.random_range(0..5) {
            0 => {
                if let Some(&i) = alive.iter().min_by_key(|&&i| self.players[i].progress) { self.players[i].progress += 1; }
                self.say("Breakthrough: the player furthest behind moves up one step.");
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
            3 => { for p in &mut self.players { p.money += 1; } self.say("Boom: everyone gains 1 money."); }
            _ => { self.tension = (self.tension - 2).max(0); self.say("Summit: tension -2."); }
        }
        self.tension = self.tension.min(10);
        if self.tension >= 10 { self.war = true; self.say("WAR. Attacks are allowed and income is halved this round."); }
        self.round += 1;
        self.say(format!("Round {} of {ROUNDS}.", self.round));
    }

    fn finish(&mut self, i: usize, why: &str) {
        self.phase = Phase::Over(i);
        self.say(format!("{} wins: {why}.", self.name(i)));
    }

    fn start_containment(&mut self, leader: usize) {
        let rivals: Vec<usize> = (0..6).filter(|&i| i != leader && !self.players[i].out).collect();
        self.triggered += 1;
        self.say(format!("{} reaches self-improvement. Containment vote!", self.name(leader)));
        if rivals.is_empty() { return self.finish(leader, "nobody is left to contain it"); }
        self.phase = Phase::Contain(Contain { leader, rivals, choices: BTreeMap::new() });
        self.resolve_if_ready();
    }

    /// Humans choose first, in any order. Returns false if this seat has no choice to make.
    pub fn vote(&mut self, seat: usize, commit: bool) -> bool {
        let stock = self.players.get(seat).map_or(0, |p| p.stock());
        let Phase::Contain(c) = &mut self.phase else { return false };
        if !c.rivals.contains(&seat) || !self.players[seat].human || c.choices.contains_key(&seat) { return false; }
        c.choices.insert(seat, commit && stock > 0);
        self.resolve_if_ready();
        true
    }

    fn resolve_if_ready(&mut self) {
        let Phase::Contain(c) = &self.phase else { return };
        if c.rivals.iter().any(|&i| self.players[i].human && !c.choices.contains_key(&i)) { return; }
        let (leader, rivals, mut choices) = (c.leader, c.rivals.clone(), c.choices.clone());
        for &i in &rivals {
            if !choices.contains_key(&i) {
                let commits = self.d6() <= 4 && self.players[i].stock() > 0;
                choices.insert(i, commits);
            }
        }
        for &i in &rivals { self.say(format!("{} {}.", self.name(i), if choices[&i] { "commits" } else { "BAILS" })); }
        let bailers = rivals.iter().filter(|i| !choices[i]).count();
        // With a single rival there is no free bail (the draft leaves this case open).
        if bailers > usize::from(rivals.len() > 1) { return self.finish(leader, "containment failed"); }
        let share = |v: i32| (v + 3) / 4;
        for &i in rivals.iter().filter(|i| choices[i]) {
            let p = &mut self.players[i];
            p.money -= share(p.money); p.compute -= share(p.compute); p.talent -= share(p.talent);
        }
        self.players[leader].out = true;
        for r in &mut self.regions {
            r.dep[leader] = 0;
            if r.owner == Some(leader) { r.owner = None; r.dep = [0; 6]; }
        }
        self.refresh();
        self.say(format!("Contained. {} is eliminated and its regions are neutral.", self.name(leader)));
        self.phase = Phase::Action;
        if self.turn == leader || self.actions == 0 { self.end_turn(); }
    }

    /// One action by the AI player rule book.
    pub fn ai_step(&mut self) {
        if !matches!(self.phase, Phase::Action) { return; }
        let me = self.turn;
        let home = self.region(self.players[me].home);
        let home_t = Target::Region(home.id.into());
        if home.owner == Some(me) && (0..6).any(|j| j != me && home.dep[j] + 2 > home.stability) && self.targets(Action::Resist).contains(&home_t) {
            self.act(Action::Resist, home_t);
            return;
        }
        let hot: Vec<Target> = self.targets(Action::Sabotage).into_iter().filter(|t| matches!(t, Target::Seat(j) if self.players[*j].progress >= TOP - 1)).collect();
        if !hot.is_empty() { let t = self.pick(hot, |_, _| 0); self.act(Action::Sabotage, t); return; }
        let inv = self.targets(Action::Invest);
        let home_t = Target::Region(self.players[me].home.into());
        if !self.players[me].is_company && inv.contains(&home_t) { self.act(Action::Invest, home_t); return; }
        if !self.targets(Action::Research).is_empty() { self.act(Action::Research, Target::None); return; }
        let value = |g: &Game, t: &Target| match t { Target::Region(id) => { let r = g.region(id); (if r.kind == "chips" { 2 } else { 1 }) + i32::from(r.owner.is_some()) } _ => 0 };
        let flip: Vec<Target> = inv.iter().filter(|t| matches!(t, Target::Region(id) if { let r = self.region(id); r.dep[me] + 2 > r.stability })).cloned().collect();
        if !flip.is_empty() { let t = self.pick(flip, value); self.act(Action::Invest, t); return; }
        if self.war {
            let att = self.targets(Action::Attack);
            if !att.is_empty() { let t = self.pick(att, value); self.act(Action::Attack, t); return; }
        }
        let (a, list) = match self.d6() {
            1..=4 => (Action::Invest, inv),
            5 => (Action::Spy, self.targets(Action::Spy)),
            _ => (Action::Push, self.targets(Action::Push)),
        };
        if list.is_empty() {
            self.say(format!("{} cannot afford that and passes.", self.name(me)));
            self.actions -= 1;
            if self.actions == 0 { self.end_turn(); }
            return;
        }
        let t = self.pick(list, |g, t| match (a, t) {
            (Action::Invest, Target::Region(id)) => { let r = g.region(id); r.dep[me] - r.stability }
            (Action::Spy, Target::Seat(j)) => g.players[*j].progress,
            _ => 0,
        });
        self.act(a, t);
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
        let (n, mut reached, mut wars, mut company, mut steps) = (5000, 0, 0, 0, 0);
        let (mut first, mut failed, mut wins) = (0, 0, [0; 6]);
        for seed in 0..n {
            let mut g = Game::new([false; 6], seed);
            let mut war = false;
            let mut at = 0;
            for _ in 0..2000 { g.ai_step(); war |= g.war; if at == 0 && g.triggered > 0 { at = g.round; } }
            first += at;
            failed += u32::from(g.log.iter().any(|m| m.contains("containment failed")));
            if let Phase::Over(w) = g.phase { wins[w] += 1; }
            assert!(matches!(g.phase, Phase::Over(_)), "seed {seed} did not finish");
            reached += u32::from(g.triggered > 0);
            wars += u32::from(war);
            company += g.players.iter().filter(|p| p.is_company).count();
            steps += g.players.iter().map(|p| p.progress).sum::<i32>();
        }
        println!("games {n}: breakthrough in {reached}, war in {wars}, company takeovers {company}, average final step {:.1}", steps as f64 / (n * 6) as f64);
        println!("first breakthrough round {:.1}, leader won by failed containment {failed}, wins by seat {wins:?}", f64::from(first) / f64::from(reached.max(1)));
    }

    #[test]
    fn one_bailer_is_contained_two_are_not() {
        for (bail, contained) in [(1, true), (2, false)] {
            let mut g = Game::new([true; 6], 1);
            g.players[0].progress = 9;
            assert!(g.act(Action::Research, Target::None));
            for seat in 1..6 { assert!(g.vote(seat, seat > bail)); }
            assert_eq!(g.players[0].out, contained);
            assert_eq!(matches!(g.phase, Phase::Over(0)), !contained);
        }
    }

    #[test]
    fn illegal_moves_are_refused() {
        let mut g = Game::new([true; 6], 1);
        assert!(!g.act(Action::Invest, Target::Region("aus".into())));
        assert!(!g.act(Action::Attack, Target::Region("use".into())));
        assert!(!g.vote(1, true));
    }
}
