# Recursive: The Takeover, first draft rules

Jan 1, 2027

## Premise and goal

Recursive: The Takeover is an in-person strategy board game in the spirit of Risk, where countries race to a self-improving AI. A computer version for web or WebXR would follow the same rules. A game should ideally last about an hour.

- Each player is a country. A company taking over a country is parked for now.
- The race is won by reaching the self-improvement breakthrough and surviving the rivals’ last attempt to contain it.
- Items marked *(proposed)* are suggestions that still need a decision.

## Map and setup

The board is a world map divided into resource areas.

A game always has six seats, and AI players fill any seat without a human, and AI seats are openly labelled. That leaves the leader five rivals during containment.

*(Proposed)* AI players bluff and sometimes bail, so humans cannot count on their help.

- *(Proposed)* 20–30 regions, each mainly supplying one thing: chip fabs, energy, talent or markets.
- *(Proposed)* Resources are compute, money and talent.
- *(Proposed)* Each region has a **stability** score and a **dependence** meter for each player active there.
- *(Proposed)* Each player takes a home country.
- *(Proposed)* Public tracks show global tension and each player’s self-improvement progress.

Everything in the board game can be done by a person, with no app or computer.

*(Proposed)* The box holds the map board, region and dependence tokens, resource counters, event cards, a commit card and a bail card for each seat, one six-sided die and the AI player rule book.

## Turn structure

Each turn has three phases.

1. **Income:** collect compute, money and talent from what you control.
2. **Action:** invest, build, lobby, research, spy or attack. *(Proposed: three actions per turn.)* Spying costs 2 money and takes either up to 2 chips (compute) or up to 2 talent from one rival; the spy chooses which.
3. **Event:** draw a breakthrough, scandal, embargo or similar shock that changes the board.

## Building

A player can spend an action and 5 money to put a University (+1 talent each turn), a Fab (+1 chips, that is compute, each turn) or a Market (+1 money each turn) in a region they hold. A region holds at most two buildings. They stay with the region, so whoever takes it gets them.

## Taking regions and countries

Regions are mostly won by influence, not dice combat.

- Players spend money and compute to raise dependence, for example by building data centres or offering cheap AI services.
- When a company’s dependence in a region passes its stability, the region flips to that player.

*(Proposed)* Investing costs 1 money and 1 compute. There is no base income: each turn a player gets only what their regions give. A home gives 1 money, 1 compute and 1 talent, and a chip region gives 2 compute. Neutral regions have no loyalty, so one invest takes them.

A rival that takes over a region takes that territory from you. You are eliminated only when you have no territories left.

A player protects a region they hold with one action, in either of two ways. Raise loyalty: pay 1 money to add 1, up to 8; it is lost if the region is taken. Remove rivals: pay 1 money for each rival point removed, strongest rival first, as many as can be paid for.

## Tension and war

War is possible but rare, and players can deliberately push the world towards it.

- *(Proposed)* Embargoes, sabotage and rapid takeovers raise a global tension track.
- *(Proposed)* If the track reaches 10, the next round is a war. Attacking (2 money, 1 talent) takes a neighbouring region at once, and income is halved and rounded down. The war ends after one full round in which no country is taken by attack, and the track then drops to 6.
- *(Proposed)* Some positions profit from war, such as a company selling defence AI.

*(Proposed)* Raising tension adds 1 point, war starts at 10, and the track falls by 1 after each round without a war.

## Technology and copying

Rivals can copy any technology except the final breakthrough, so no one gets far ahead.

- A new technology reaches the other players a few turns later. *(Proposed: 2–3 turns.)*
- *(Proposed)* Copying costs less than inventing.
- *(Proposed)* Spending on security lengthens the delay, and spending on espionage shortens it.

## Breakthrough track and game length

The breakthrough is step 10 on a public track, aiming for a game of about an hour. *(All details below are proposed and need playtesting.)*

- A research action moves a player up one step. It costs compute and talent, each: 1 for steps 1 and 2, then 1 more every second step, up to 5 for steps 9 and 10.
- Being high on the track pays extra money each turn: +1 at steps 5 and 6, +2 at 7 and 8, +3 at 9 and 10.
- A player can research at most twice a turn, so progress has a speed limit.
- A player three or more steps behind the leader gets one free step each round, through copying.
- Sabotage knocks a rival back one step.
- Step 10 cannot be copied. Reaching it starts the containment attempt.
- There is no round limit: the game runs until someone wins by breakthrough, or only one player is left.


## Breakthrough and containment

Reaching self-improvement starts a runaway loop that wipes the board in one or two strikes unless the others contain it. Progress towards it is public, and it cannot be copied.

The win is not instant. The other players get one last chance to contain the leader:

1. Players negotiate openly, across the table or on something like WhatsApp. No promise is binding.
2. Each rival secretly chooses to **commit** resources or **bail**.
3. All choices are revealed at once.

| Rivals who bail | Result |
| --- | --- |
| None | The leader is contained |
| One | The leader is contained, and the bailer keeps their resources and is likely to win |
| Two or more | Containment fails and the leader wins |

*(Proposed)* Each rival who commits pays the same fixed share, and containment needs one share fewer than the number of rivals. Two bailers therefore leave it short. A rival who cannot pay the share counts as bailing.

Containment should be very hard to pull off. The temptation to be the one who bails is what makes it so.

After a successful containment, the leader is eliminated from the game, their regions become neutral and play continues. Players in third or fourth place can still come back and win.

## AI player rule book

AI players follow a fixed procedure with a six-sided die, so anyone at the table can run them. *(All details below are proposed.)*

For each action, take the first rule that applies:

1. **Defend:** if a rival can flip its home country next turn, protect it, paying for as many points as it can.
2. **Stop the leader:** if a rival is one step from the breakthrough, sabotage that rival.
3. **Expand:** while it holds fewer than 4 regions, invest in the region closest to flipping.
4. **Research:** if it can afford to, and has not already done so twice this turn.
- **Build:** otherwise, if it has 5 money and room, build a Market if its money income is its lowest, otherwise a University if its talent income is lower than its chips income, else a Fab. Build at home if there is room.
5. **Take:** if it can flip a region now, invest there. Pick chip regions and rivals’ regions first.
6. **Attack:** during a war, seize a neighbouring region.
7. **Otherwise, roll the die** using the table below.

| Roll | Action |
| --- | --- |
| 1–4 | Invest in the region closest to flipping |
| 5 | Spy on the most advanced rival, stealing whichever of chips or talent it has more of |
| 6 | Push global tension up |

If two targets tie, roll to choose between them.

**Containment:** each AI rival rolls once, after the humans have locked in their choices. On 1–4 it commits, and on 5 or 6 it bails. With five AI rivals, containment then succeeds about 46% of the time.

## Open questions

- [ ] How big is the fixed share each committing rival pays for containment?
- [ ] With no round limit, does a game still finish in about an hour?
