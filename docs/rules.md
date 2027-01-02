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
- Choose at random which country goes first, for example by rolling a die and rolling again on a 5 or 6.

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

Countries take turns in the order in the table above, starting from the one that goes first and going back to the top after Brazil. After all four, the round ends. The same country goes first in every round.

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
| Attack | 5 money, 1 talent | War only: take a neighbouring region at once |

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

For each AI action, go down this list and do the first thing it can. Then start again from the top for its next action.

1. **Defend:** if a rival's next invest would take its home, raise its home's loyalty.
2. **Stop the leader:** if a rival is at step 9, sabotage that rival.
3. **Build:** build for its scarcest resource: a Market for money, a Fab for chips, a University for talent. Build in the region nearest home that has room.
4. **Take:** invest in a region that this one invest will take.
5. **Research:** move up a step.
6. **Attack:** in a war, take a region from whichever rival is furthest up the track.

If it can do none of these, it ends its turn and keeps what it has.

**Scarcest resource:** the one it earns least of each turn. If tied, money comes first, then chips, then talent.

**Choosing a region in rules 4 and 6:** prefer one that gives its scarcest resource, then one with a building, then a chip region.

If there is still a tie, roll a die to choose.

**Cyber attack:** each AI rival rolls a 12-sided die once, after the people have bid, and bids the number rolled. It bids less if it cannot pay. In the first cyber attack of the game, each AI bids 1 less than its roll.

## In the box

*(Proposed)* Map board, region and point tokens, loyalty and building tokens, resource counters, a track marker for each country, a tension marker, bid cards numbered 0 to 12 for each country, one six-sided die, one 12-sided die and this rule book.

## Open questions

These come from 5,000 simulated games between AI players only, so people may play differently.

- Games are long: a typical one takes about 17 rounds and 1 in 10 takes 46 or more, which may be more than the hour we want.
- War is meant to be rare, but it happens in about 2 games in 3.
- The countries are not quite even: in AI-only games America wins about 31 in 100, China 27, Europe 25 and Brazil 18.
- Conquest may still be too strong: an AI that never researches and only builds, invests and attacks wins about 4 games in 10 against three that follow the rule book.

## Ideas not in the game yet

- Companies that can take over a country.
- Copying technologies with a delay, affected by security and espionage.
- Countries that profit from war.
