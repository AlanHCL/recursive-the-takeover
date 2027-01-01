# Recursive: The Takeover, first draft rules

Jan 1, 2027

## Premise and goal

Recursive: The Takeover is an in-person strategy board game in the spirit of Risk, where countries and AI companies race to a self-improving AI. A computer version for web or WebXR would follow the same rules. A game should ideally last about an hour.

- Each player begins as a country, and power shifts to an AI company that can take the country over.
- The race is won by reaching the self-improvement breakthrough and surviving the rivals’ last attempt to contain it.
- Items marked *(proposed)* are suggestions that still need a decision.

## Map and setup

The board is a world map divided into resource areas.

A game always has six seats, and AI players fill any seat without a human, and AI seats are openly labelled. That leaves the leader five rivals during containment.

*(Proposed)* AI players bluff and sometimes bail, so humans cannot count on their help.

- *(Proposed)* 20–30 regions, each mainly supplying one thing: chip fabs, energy, talent or markets.
- *(Proposed)* Resources are compute, money and talent.
- *(Proposed)* Each region has a **stability** score and a **dependence** meter for each company active there.
- *(Proposed)* Each player takes a home country and that country’s AI company, which starts small.
- *(Proposed)* Public tracks show global tension and each player’s self-improvement progress.

Everything in the board game can be done by a person, with no app or computer.

*(Proposed)* The box holds the map board, region and dependence tokens, resource counters, event cards, a commit card and a bail card for each seat, one six-sided die and the AI player rule book.

## Turn structure

Each turn has three phases.

1. **Income:** collect compute, money and talent from what you control.
2. **Action:** invest, build, lobby, research, spy or attack. *(Proposed: three actions per turn.)*
3. **Event:** draw a breakthrough, scandal, embargo or similar shock that changes the board.

## Taking regions and countries

Regions are mostly won by influence, not dice combat.

- Companies spend money and compute to raise dependence, for example by building data centres or offering cheap AI services.
- When a company’s dependence in a region passes its stability, the region flips to that company.
- When this happens to a home country, the same player carries on as the company, with the country’s territory behind it.

*(Proposed)* A home company needs less to take over its own country: dependence above 3, which is two investments. Every home region supplies compute, so no seat starts ahead. Each turn a player gets a base of 2 money, 3 compute and 3 talent, plus 1 per region held (2 compute for a chip region).

A rival’s company that takes over a region takes that territory from you. You are eliminated only when you have no territories left.

A country can fight back with regulation or nationalisation, but it should be quite hard.

- *(Proposed)* Resisting costs political capital and risks a chip embargo or talent flight.
- *(Proposed)* Resisting gets harder as dependence rises, so timing matters.

## Tension and war

War is possible but rare, and players can deliberately push the world towards it.

- *(Proposed)* Embargoes, sabotage and rapid takeovers raise a global tension track.
- *(Proposed)* At the threshold, a conflict phase starts: territory can be taken by force and every economy suffers.
- *(Proposed)* Some positions profit from war, such as a company selling defence AI.

*(Proposed)* Raising tension adds 1 point, war starts at 10, and the track falls by 1 after each round without a war.

## Technology and copying

Rivals can copy any technology except the final breakthrough, so no one gets far ahead.

- A new technology reaches the other players a few turns later. *(Proposed: 2–3 turns.)*
- *(Proposed)* Copying costs less than inventing.
- *(Proposed)* Spending on security lengthens the delay, and spending on espionage shortens it.

## Breakthrough track and game length

The breakthrough is step 10 on a public track, sized for a game of about an hour. *(All details below are proposed and need playtesting.)*

- A research action moves a player up one step. It costs compute and talent, each: 1 for steps 1–4, 2 for steps 5–8 and 3 for steps 9–10.
- A player can research at most twice a turn, so nobody can finish before round 5.
- A player three or more steps behind the leader gets one free step each round, through copying.
- Sabotage knocks a rival back one step.
- Step 10 cannot be copied. Reaching it starts the containment attempt.
- The game ends after round 8. If nobody has won, the player holding the most regions wins.

| Part of the game | Minutes |
| --- | --- |
| Setup | 5 |
| 8 rounds at about 6 minutes each | 48 |
| Containment attempts | 7 |
| **Total** | **60** |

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

1. **Defend:** if a rival can flip its home country next turn, resist.
2. **Stop the leader:** if a rival is one step from the breakthrough, sabotage that rival.
3. **Grow at home:** while still a country, invest in the home region.
4. **Research:** if it can afford to, and has not already done so twice this turn.
5. **Take:** if it can flip a region now, invest there. Pick chip regions and rivals’ regions first.
6. **Attack:** during a war, seize a neighbouring region.
7. **Otherwise, roll the die** using the table below.

| Roll | Action |
| --- | --- |
| 1–4 | Invest in the region closest to flipping |
| 5 | Spy on the most advanced rival |
| 6 | Push global tension up |

If two targets tie, roll to choose between them.

**Containment:** each AI rival rolls once, after the humans have locked in their choices. On 1–4 it commits, and on 5 or 6 it bails. With five AI rivals, containment then succeeds about 46% of the time.

## Open questions

- [ ] How big is the fixed share each committing rival pays for containment?
- [ ] Can six seats really finish a round in about 6 minutes? Playtest the ten-step track.
