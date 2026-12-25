# Smallwater

**Try it:** https://sonyekook-hub.github.io/smallwater/ · **Video:** https://sonyekook-hub.github.io/smallwater/demo.mp4

Smart city tools help towns grow. Smallwater shows a shrinking town which water pipes can rest, without cutting anyone off.

Open `index.html` in a browser. It is one file with no server and no install. It works offline.

## What to look at first

1. Press **Play the story**. Half the blocks in a real Kentucky network empty, the water gets old, and pipes are rested one at a time until it is fresher again.
2. Press **Run EPANET now**. Your device simulates ten days of flow, opens a hydrant for two hours at every lived-in block and prints its own result next to the stored one.
3. Press **Open an .inp file** and pick any file from `networks/`, or your own. The search runs on your device and ends with a numbered list.
4. Under the list, press **Save as an EPANET file**. It writes the town with the resting pipes closed. One run in EPANET 2.2 gives the water age shown on the page. I checked that for all nine half-empty towns in the EPA's own build. The original files in `networks/` give larger ages, because EPANET takes their water towers for columns of water down to the ground. The section "How the tanks are read" explains it.

## The rules

A closure is kept only if all six hold on every block with people, compared with leaving every pipe open:

| Promise | Test |
|---|---|
| Nobody is cut off | A path of open links joins every lived-in block to a source. One broken pipe cuts off at most a tenth of the lived-in blocks, or no more than it would with every pipe open |
| Pressure holds | Over the last six days of the run no block falls below 30 psi and none rises above 150, the range Kentucky allows. A block that had less than 30 with every pipe open keeps at least 20. A block that was already above 150 gets no higher (within 1%) |
| Fire crews get water | A hydrant at the block runs for two hours from the busiest hour of the day on, at 500 gallons a minute, or at 250 where 500 was not possible. All that time the pressure there and at every other lived-in block keeps 20 psi, to within 0.2 psi, wherever it did before. A block that had 18 to 20 psi left keeps what it had |
| Reserves hold | Hours of stored water are not below the full town's |
| Water gets no older | The average block and the share of blocks past 72 hours are not worse |
| No tank goes stale | Water in each tank in use is under 72 hours old, or no older than it would be with every pipe open. Two runs of the same town differ by a few percent, so 8% is allowed |

Each run covers ten days and averages the last six. The fire test is a run of its own in ten-minute steps, and it starts from a bad moment: the busiest hour, every tank as low as it gets at that hour on any of those six days, and every pump that a tank level switches is off. The town with every pipe open is tested from the same kind of start. The tanks run down while the hydrant is open. Tanks can take months to settle, so every run starts from the age its tanks would settle to: the age of the water coming in plus volume divided by inflow, capped at 60 days.

## Results with half of the blocks empty

| Network | Pipe resting | Water age, every pipe open | Water age, pipes resting | Water age, full town | Blocks past 3 days |
|---|---|---|---|---|---|
| Kentucky system 2 | 32% | 57 h | 55 h | 31 h | 27% to 27% |
| Kentucky system 4 | 27% | 106 h | 96 h | 57 h | 72% to 62% |
| Kentucky system 5 | 34% | 39 h | 31 h | 31 h | 16% to 10% |
| Kentucky system 6 | 29% | 74 h | 45 h | 39 h | 46% to 12% |
| Kentucky system 7 | 23% | 49 h | 47 h | 62 h | 16% to 11% |
| Kentucky system 8 | 14% | 111 h | 84 h | 50 h | 34% to 32% |
| L-Town | 12% | 16 h | 16 h | 7 h | 13% to 13% |
| KL network | 49% | 13 h | 8 h | 7 h | 0% to 0% |
| EPANET example 3 | 32% | 19 h | 16 h | 24 h | 0% to 0% |

In Kentucky 2 and 7 and in L-Town the pipe can rest, but the water age hardly changes. Resting pipe there saves upkeep, not hours.

Water age is the plain average over the lived-in blocks: every block counts once, however much water it uses. My companion project The Half-Empty Town counts every litre once, so its hours differ a little for the same network. 2,589 of the 2,862 lived-in blocks can supply 500 gallons a minute for two hours with every pipe open, and 129 more can supply 250. All of them still can with the pipes resting.

### How the tanks are read

The files give tank levels from the ground up. One tank of Kentucky 6 has a lowest level of 145 feet and a highest of 165. EPANET takes that for a column of water 165 feet deep. I count the working band between the two levels, and a tenth of the depth below it.

The files themselves speak for this reading. In 17 of the 21 Kentucky tanks the band holds 200,000, 250,000, 500,000 or a million gallons, within 2%. The columns down to the ground would hold 1.7 to 8.2 times as much. So the water is in the band, and what is below it is the tower.

The choice changes the hours a lot. The same method with the whole column counted as water (`node tools/tanks.mjs`) gives:

| Network | Page: every pipe open | Page: resting | Page: full town | Whole column: every pipe open | Whole column: resting | Whole column: full town |
|---|---|---|---|---|---|---|
| Kentucky system 2 | 57 h | 55 h | 31 h | 186 h | 187 h | 101 h |
| Kentucky system 4 | 106 h | 96 h | 57 h | 168 h | 167 h | 100 h |
| Kentucky system 5 | 39 h | 31 h | 31 h | 60 h | 50 h | 47 h |
| Kentucky system 6 | 74 h | 45 h | 39 h | 233 h | 126 h | 117 h |
| Kentucky system 7 | 49 h | 47 h | 62 h | 88 h | 83 h | 118 h |
| Kentucky system 8 | 111 h | 84 h | 50 h | 193 h | 163 h | 131 h |
| L-Town | 16 h | 16 h | 7 h | 16 h | 16 h | 7 h |
| KL network | 13 h | 8 h | 7 h | 13 h | 8 h | 7 h |
| EPANET example 3 | 19 h | 16 h | 24 h | 19 h | 16 h | 26 h |

Read that way the Kentucky ages are 1.5 to 3.3 times as high with every pipe open. The plans were found with my reading. With the whole column counted they still make no town more than one percent worse. Kentucky 2 goes from 186 to 187 hours.

These are settled values. If you open a published file and run it for 40 days from fresh water, the water in the towers is still getting older. Kentucky 6 then goes from 200 to 116 hours, Kentucky 4 from 151 to 144, and Kentucky 2 from 124 to 122.

I also tested the obvious shortcut, keeping only the shortest route to every block and closing the rest. It broke at least one promise in all nine networks. Fire flow was lost in all nine, at up to 583 blocks, and pressure fell below 30 psi in eight.

Which blocks empty matters. In six more random draws for Kentucky system 6, 9 to 36% of the pipe could rest and the water got 0 to 19% fresher. The draw used in this project is the best of the seven, and I searched it the longest.

The price is backup, because a ring can feed a block from two sides. In Kentucky system 6 a break at a random spot now cuts off 0.6 lived-in blocks on average instead of 0.3, and never more than 12 of 249. Not every block gains either. Across the nine plans 192 lived-in blocks fall back under three days and 24 pass it.

I repeated the half-empty results with a newer engine release, EPANET 2.3.5. Eight of the nine networks give the same water age within 1%, and all six promises hold there too, with the same two-hour fire test. Kentucky system 8 does not. In its published file one pump can never start: it waits for tank T-5 to fall below 86 feet, and the lowest level of that tank is 121 feet. With the newer release its other pumps deliver less, and pressure falls below 20 psi at some blocks even with every pipe open. So I count its promises as kept in EPANET 2.2 only, and the file needs repair before any plan is used. The two releases also disagree about Kentucky system 5 when it is full.

Each network also has six other stages, from 90% down to 30% of the blocks lived in. In EPANET 2.2 all 54 of these plans keep all six promises. In EPANET 2.3.5, 45 of the 54 pass. The others are Kentucky system 5 at 90, 80 and 70%, Kentucky system 6 at 90% and Kentucky system 8 at 90, 80, 70, 60 and 30%.

Ten days is short for a water network, because tanks can take months to settle. I repeated the half-empty results with 40-day runs. In all nine networks the plan is still fresher than doing nothing and pressure still holds. The average water age differs from the ten-day value by 2% in the median case and 9% at most.

Water age is simulated in 15-minute steps. I repeated the half-empty results with one-minute steps. Seven networks change by less than 3%. Kentucky systems 5 and 7 change by up to 12% and 4%, so those two use one-minute steps everywhere in this project.

## Two mistakes I found in my own test

Until two days before the deadline my fire test added 500 gallons a minute to a block's own demand. EPANET multiplies that demand by the factor of the hour, which is 0.33 at midnight in the Kentucky files, so only 165 gallons were drawn. A check with the EPA's own build of the engine caught it: with a real 500 gallons the finished plans would have taken fire flow from 767 of 1,869 blocks. The hydrant now has a demand entry and a constant pattern of its own, the test runs at the busiest hour and looks at every other lived-in block too, everyday pressure has to stay within 30 to 150 psi instead of just above 20, and one broken pipe may not cut off more than a tenth of the blocks. All plans were searched again. `tools/native.py` repeats the check.

The repaired test had a second fault. It opened the hydrant for one moment, with the tanks at the level the file starts from. A fire takes hours, and a tank runs down in that time. Now each town first runs until it settles, and the hydrant stays open for two hours from the busiest hour on. Every tank starts as low as it gets at that hour, and a pump that a tank level switches starts turned off, because on some evenings it is. In that test the plans I had took fire flow from 201 of the 2,718 blocks that could supply 500 or 250 gallons a minute, 170 of them in Kentucky system 6, where one pump makes the difference. I repaired the plans of six networks, by waking pipes and by searching again, until none was lost. The nine half-empty plans now rest 405 km instead of 445. In Kentucky system 6 the water age went from 44.6 to 45.4 hours.

## Files

```
index.html          the finished page
src/core.mjs        network model, search and final audit
src/ep.mjs          thin binding to the EPANET toolkit
src/glue.mjs        web worker
src/app.js          map, story and controls
src/template.html   page text and styles
src/build.mjs       puts everything into index.html
tools/check.mjs     recomputes the stored plans and checks all six promises
tools/search.mjs    looks for a better plan at one stage of shrinking
tools/order.mjs     orders the closures so a crew can stop after any step
tools/shortcut.mjs  the obvious shortcut, for comparison
tools/engines.mjs   repeats the results with a newer engine
tools/tanks.mjs     repeats them with tanks read as columns of water down to the ground
tools/native.py     checks the plans with the EPA's own EPANET 2.2, without the code above
networks/           nine published EPANET models, unchanged
results/            the stored plans and maps
vendor/             EPANET for WebAssembly from epanet-js (MIT), Overpass typeface (OFL)
```

Node 20 or newer, nothing to install:

```
node tools/check.mjs ky6     # a few minutes
node tools/search.mjs ky6    # a few minutes
node src/build.mjs           # writes index.html
```

The independent check needs Python and one package:

```
pip install wntr
python tools/native.py            # all nine half-empty towns, a few minutes
python tools/native.py ky6 0.3    # one town with 30% of its blocks lived in
```

The stored plans are the best of several searches from different starting plans. Who leaves is random with seed 3.

## Limits

* The models are published research files of working systems with names removed. A utility must use its own file.
* Who leaves is random. Real addresses will change the answer.
* It simulates water age, pressure and fire flow. It does not simulate disinfectant, temperature, water hammer or rust stirred up when flow turns round.
* The files do not list valves. Each closure assumes a valve at both ends so the pipe can be shut and drained.
* Fire flow is tested at the lived-in blocks, one hydrant at a time, for two hours. Two fires at once, a longer fire or the loss of a pump that normally runs all day are not tested.
* Kentucky's rule speaks of static pressure at the customer's service pipe. The model gives the pressure at the block's point on the main while water flows. The rule also limits how far apart the highest and lowest pressure of one pressure district may be. The files do not show districts, so that is not checked.
* The 500 gallons a minute and 20 psi of the fire test are not Kentucky's numbers. Its rule for fire service asks for 250 gallons a minute for at least two hours. The test asks for twice that wherever it was possible and for Kentucky's 250 where it was not. Local fire codes may ask for more. Both numbers are in `src/core.mjs`. The promise is about a fire that starts at the busiest hour. I also started the fire at all the other even hours, and at every fourth hour in L-Town. At 19 of the 2,862 blocks the promise fails at one of those hours.
* The published pumps run at constant power. In Kentucky 4 and 5 every tank is full for some hours a day once half of the use is gone, and the simulated pressure then climbs far above 150 psi, with or without the plan. A real pump would be switched off.
* The fire promise holds to within 0.2 psi. That is 14 cm of water, the last digit of a model like this. Three separate checks, with different starting days and time steps, put one block of Kentucky 2 and one of Kentucky 6 at 19.9 psi at the lowest. Nine blocks had 18 to 20 psi left with every pipe open, and they lose less than 0.1.
* The published files start some tanks lower than the settled towns ever let them fall. From those levels four blocks of Kentucky 5 would drop to 17 psi at 500 gallons a minute.
* 144 of the 2,862 lived-in blocks could not supply even 250 gallons a minute for two hours before a pipe was closed. No promise protects them. Under the plans 25 of them lose more than 10 psi if a hydrant tries to draw that much.
* The reserve is measured in hours, and a fire does not shrink with the town. The smallest reserve left in a network with tanks is 804 m³ in L-Town. Two hours at 500 gallons a minute use 227 m³.
* Kentucky also asks for a day of average use in storage. In its working band Kentucky 6 holds 17 hours when full and 20 under the plan. The other five Kentucky plans keep more than a day.
* Rings are also a backup. The first promise limits how much of it is given up.
* A resting pipe must be flushed and disinfected before it is used again.
* Water age depends on how the tanks are read, as shown above. The reserve counts only the working band.
* The L-Town file accepts a rough solution of the flows. With a hydrant open that can be several psi off at a block, so the fire test always solves finely.
* EPANET obeys a clock control once. EPANET example 3 has a seven-day timetable, so it is repeated for longer runs.
* An engineer has to test on site before any valve is turned, and the regulator has to know before a tank leaves service.

## Sources

* Kentucky systems 2 and 4 to 8: Jolly, Lothes, Bryson and Ormsbee, *Research Database of Water Distribution System Models*, J. Water Resour. Plann. Manage. 140(4), 2014. Files from the KIOS EPANET-Benchmarks collection.
* L-Town: KIOS Research and Innovation Center of Excellence, BattLeDIM 2020.
* KL network and EPANET example 3: KIOS EPANET-Benchmarks collection and US EPA.
* 30 to 150 psi: Kentucky Administrative Regulations, 807 KAR 5:066, Section 5. https://apps.legislature.ky.gov/law/kar/titles/807/005/066/
* 20 psi at every connection during fire flow: Nevada Administrative Code 445A.6711, as one state's rule. https://regulations.justia.com/states/nevada/chapter-445a/public-water-systems/design-construction-operation-and-maintenance/section-445a-6711
* EPANET 2.2: US EPA and Open Water Analytics. Browser build: epanet-js by Luke Butler (MIT). WNTR by US EPA for the independent check.
* Typeface: Overpass (SIL Open Font License).
* Claude (Anthropic) was used for coding help and drafting. Water results come from EPANET runs.

## License

MIT for the code in `src/` and `tools/`. Network files belong to their authors.
