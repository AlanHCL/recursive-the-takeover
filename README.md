# Recursive: The Takeover (prototype)

A Rust server runs the game. Browsers and headsets connect over WebSockets.

## Run

    cargo run --release

Open http://127.0.0.1:8080. Claim one or more seats and start; empty seats are AI.

Opening the plain address gives you your own game. To play together, send the others your
invite link (the address with `#code` on the end). Latecomers can take over an AI seat.
For other phones or computers on your network: `BIND=0.0.0.0:8080 cargo run --release`,
then open `http://<your-computer's-IP>:8080`. Only do this on a network you trust.

WebXR needs `localhost` or HTTPS. For a headset, either forward the port over USB
(`adb reverse tcp:8080 tcp:8080`, then open `http://localhost:8080` in the headset)
or put an HTTPS reverse proxy in front of the server.

`cargo test --release -- --nocapture` runs the rule tests and 5,000 all-AI games.

## Publish on Render

1. In the Render dashboard choose **New > Blueprint** and pick this repository.
2. Apply it. Render reads `render.yaml`, builds the `Dockerfile` and gives you an HTTPS address.

HTTPS means WebXR works in a headset at that address.

Before sharing an invite link: there is no password, so anyone who has it can take a free
seat, and anyone seated can reset that game. Games are held in memory and are lost on a
restart or redeploy, including when a free instance sleeps. An empty game expires after an hour.

## Documents

- [`docs/rules.md`](docs/rules.md): the draft rules (a copy taken at export).
- [`docs/chat.md`](docs/chat.md): the design chat, voice call included.

## Tuning (against AI-only games)

- The company takeover of a home country is parked for now. Investing costs 1 money and 1 compute.
- A University (+1 talent), Fab (+1 compute) or Market (+1 money) costs 5 money; a region holds one building.
- Research costs compute and talent, each: 1 for steps 1-2, then 1 more every second step (5 for steps 9-10).
- Money bonus each turn: +1 at steps 5-6, +2 at 7-8, +3 at 9-10.
- Trade: 3 talent buys 1 chip.
- Protect: raise your region's loyalty (1 money a point, up to 8). Rival points stay where they are.
- No base income: you get what your regions give. A home gives 1 money, 1 compute and 1 talent; chip regions give 2 compute. Players start holding 1 of each.
- Neutral regions have no loyalty, so one invest takes them. Canada, Andes, Central Asia and Australia supply talent.
- Raise tension is +1, and tension cools by 1 each round without a war.
- AI order: defend, stop the leader, build for the scarcest resource, take, research, attack. Otherwise it ends its turn. It never spies, trades or raises tension.
- Attack costs 5 money and 1 talent. At 2 money, an AI that only conquered won about 8 games in 10 against three that followed the rule book; at 5 it wins about 4. More talent instead did not help.
- A random country goes first. With America always first it won about half of AI-only games; now it wins about 31%.

## Choices the draft rules did not cover

These are placeholders, not decisions:

- A cyber attack bid is 0 to 12. An AI bids its roll on a 12-sided die, as far as it can pay. In the game's first cyber attack it bids 1 less.
- A cyber attack that lands ends the leader's turn.
- Starting resources, action costs, region stability (neutral 3, owned 4, home 5).
- Investing adds 2 dependence; it reaches only regions next to yours (or your home).
- One event per round. Tension resets to 4 after a war round.
- No round limit (AI-only games take a median of 17 rounds, the longest 258).
- Anyone seated in a game can reset it.
- Anyone seated can kick a player who has been gone for 60 seconds, or who has kept the game waiting that long without touching it. The AI takes the seat, and the player can claim it back. `AWAY_S` changes the 60.
