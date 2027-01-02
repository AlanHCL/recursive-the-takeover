# Recursive: The Takeover, rules

Jan 1, 2027

Four countries race to a self-improving AI. This is the rule book for the board game, and the web and headset versions follow it.

## Goal

Be the first to step 10 on the breakthrough track and survive the cyber attack. You also win if you are the only country left.

There is no round limit.

## Players

There are always four countries. Any country without a person is played by the AI rule book, and is openly labelled as AI.

| Country | Home region |
| --- | --- |
| America | US West |
| Europe | West Europe |
| China | China |
| Brazil | Brazil |

## Setup

- Each country holds its home region. The other 20 regions are neutral.
- Each country starts with 1 money, 1 chip and 1 talent, and stands at step 0.
- Tension starts at 0.

## The map

Regions are neighbours if a dotted line joins them on the map: gold over land, blue over sea.

| Region gives | Each turn | Regions |
| --- | --- | --- |
| Talent | +1 talent | Canada, US West, Mexico, Andes, Britain, East Europe, Central Asia, Southeast Asia, Australia |
| Market | +1 money | US East, Brazil, West Europe, West Africa, China, North Africa, India, Argentina |
| Energy | +1 chip | Nordics, Southern Africa, Gulf, Russia |
| Chips | +2 chips | Korea, Japan, Taiwan |

Your own home gives 1 money, 1 chip and 1 talent instead.

## Resources

- **Money** pays for most actions and for buildings.
- **Chips** (compute) and **talent** pay for research.

There is no base income. You get only what your regions, buildings and track position give.

## Your turn

1. Collect your income.
2. Take up to three actions. You may end your turn early.

Countries take turns in the order in the table above. After all four, the round ends.

## Actions

| Action | Cost | Effect |
| --- | --- | --- |
| Invest | 1 money, 1 chip | Put 2 points in a neighbouring region you do not hold |
| Protect: raise loyalty | 1 money | Add 1 loyalty to a region you hold, up to 8 |
| Build a University | 5 money | +1 talent a turn |
| Build a Fab | 5 money | +1 chip a turn |
| Build a Market | 5 money | +1 money a turn |
| Research | Chips and talent, see the track | Move up one step, at most twice a turn |
| Trade | 3 talent | Get 1 chip |
| Spy: steal chips | 2 money | Take up to 2 chips from a rival |
| Spy: steal talent | 2 money | Take up to 2 talent from a rival |
| Sabotage | 3 money, 1 talent | A rival moves back a step, and tension rises by 1 |
| Raise tension | 1 money | Tension rises by 1. Not during a war |
| Attack | 2 money, 1 talent | War only: take a neighbouring region at once |

## Taking regions

A neutral region has no loyalty, so one invest takes it. A region you hold has loyalty 4, and your home has loyalty 5, plus any you have raised.

You take a region when your points in it go above its loyalty. All points and raised loyalty there are then cleared.

A country with no regions is out of the game.

## Buildings

A region holds one building. It stays with the region, so whoever takes the region gets it.

## The breakthrough track

The price of a step is paid in chips and in talent, the same number of each.

| Steps | Price of each step | Extra money a turn while there |
| --- | --- | --- |
| 1 to 2 | 1 chip, 1 talent | 0 |
| 3 to 4 | 2 chips, 2 talent | 0 |
| 5 to 6 | 3 chips, 3 talent | +1 |
| 7 to 8 | 4 chips, 4 talent | +2 |
| 9 to 10 | 5 chips, 5 talent | +3 |

## End of the round

Do these in order.

1. **Copying:** every country three or more steps behind the leader moves up one step.
2. **Tension:** in peacetime it falls by 1, unless it has reached 10. In a war, see below.
3. **Event:** one of the five events below, each equally likely. With a die, roll again on a 6.
4. **War check:** if tension is 10, a war starts.

Draw it where everyone can see it, and say what changed.

| Roll | Event | Effect |
| --- | --- | --- |
| 1 | Breakthrough | Every country tied for furthest behind moves up one step, though never to step 10 |
| 2 | Chip embargo | Everyone loses 1 chip, and tension rises by 2 |
| 3 | Scandal | The leader on the track loses 2 money |
| 4 | Productivity increase | From now on, every built Market pays 1 more money a turn |
| 5 | Summit | Tension falls by 2 |

Only Markets that players have built earn more; market regions on the map still pay 1. Productivity increases add up: after two, each built Market pays 3 money a turn. Mark each one on the board.

Tension never goes above 10 or below 0. Once it reaches 10 in peacetime, an event cannot stop the war.

## War

- Income from regions and buildings is halved, rounded down, so 1 becomes 0. The track bonus is paid in full.
- Attack takes a neighbouring region at once, even a home. Invest still works as usual.
- Events do not change tension.
- The war ends at the end of a round in which no region was taken by attack. Tension drops to 6, before that round's event.

## The cyber attack

When a country reaches step 10, the others get one last chance to stop it with a combined cyber attack.

1. Players negotiate openly. No promise is binding.
2. Each rival secretly bids 0 to 12 points. Each point costs 2 money, 1 chip and 1 talent, so you can bid only what you can pay for.
3. Bids are turned over one at a time, lowest first, and each is paid as it is shown. Nobody can change a bid once they are all in.
4. Add the bids and divide by 4, ignoring any remainder. The leader moves back that many steps.

| Total bid | The leader |
| --- | --- |
| 0 to 3 | Wins |
| 4 to 7 | Moves back 1 step |
| 8 to 11 | Moves back 2 steps |
| 12 to 15 | Moves back 3 steps |
| 16 or more | Moves back 1 step for every 4, no further than step 0 |

An attack that lands also ends the leader's turn. Nobody is eliminated, and play continues.

## AI player rule book

For each AI action, take the first rule that applies.

1. **Defend:** if a rival could take its home with one invest, raise its loyalty, if it is below 8.
2. **Stop the leader:** if a rival is at step 9, sabotage that rival.
3. **Home Market:** if it has no Market at home, build one there, if it can afford to and the home has no building.
4. **Expand for income:** while it earns less than 5 money a turn, take a neutral market region next to it, if there is one.
5. **Save for a Market:** if it has 2 money or less in the bank, has no Market and has room for one, end the turn.
6. **Expand:** while it holds fewer than 4 regions, invest in the region closest to flipping, preferring talent on a tie.
7. **Take:** if it can flip a region now, invest there. Prefer chip regions and rivals' regions.
8. **Build up:** if it can afford to and has room, build a Market if it has none, then a Fab if it has none, then a University if it has none. Build in the region nearest home that has room: home first, then its neighbours, then further out. Never build for a resource it already produces 6 or more of a turn.
9. **Attack:** during a war, first finish off a weak rival: if one holding 3 regions or fewer is in reach, attack it as many times as it can pay for, weakest first. Otherwise seize one neighbouring region, at most once a turn, and only if it holds more talent than its next research step costs.
10. **Research:** if it can afford to, and has not already done so twice this turn.
11. **Build more:** if it can afford to and has room, build a Market while it earns fewer than 6 money a turn. Otherwise build a University if its talent income is lower than its chip income, or a Fab if not, only for a resource it produces fewer than 6 of. Build in the region nearest home that has room: home first, then its neighbours, then further out.
12. **Trade:** with its last action, if it is short of chips for its next step and holds at least 3 more talent than that step costs, trade 3 talent for a chip.
13. **Save up:** money matters most. While it holds 4 or more regions, has room for a Market and has built none, it does not roll the die: the action is not used and it keeps its money.
14. **Otherwise, roll the die.** If it cannot afford the result, the action is lost.

| Roll | Action |
| --- | --- |
| 1 to 4 | Invest in the region closest to flipping |
| 5 | Spy on the most advanced rival, stealing whichever of chips or talent it has more of |
| 6 | Raise tension |

If two targets tie, roll to choose between them. AI countries raise loyalty only to defend their home.

**Cyber attack:** each AI rival rolls a 12-sided die once, after the people have bid, and bids the number rolled. It bids less if it cannot pay. In the first cyber attack of the game, each AI bids 1 less than its roll.

## In the box

*(Proposed)* Map board, region and point tokens, loyalty and building tokens, resource counters, a track marker for each country, a tension marker, bid cards numbered 0 to 12 for each country, one six-sided die, one 12-sided die and this rule book.

## Open questions

These come from 5,000 simulated games between AI players only, so people may play differently.

- Games are long: a typical one takes about 19 rounds, which may be more than the hour we want.
- War is meant to be rare, but it happens in about 2 games in 3.
- The countries are uneven: in AI-only games America wins about 4 games in 10 and Brazil about 1 in 6.

## Ideas not in the game yet

- Companies that can take over a country.
- Copying technologies with a delay, affected by security and espionage.
- Countries that profit from war.
