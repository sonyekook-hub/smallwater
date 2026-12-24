# Smallwater

**Try it:** https://sonyekook-hub.github.io/smallwater/ · **Video:** https://sonyekook-hub.github.io/smallwater/demo.mp4

Smart city tools help towns grow. Smallwater shows a shrinking town which water pipes can rest, without cutting anyone off.

Open `index.html` in a browser. It is one file with no server and no install. It works offline.

## What to look at first

1. Press **Play the story**. Half the blocks in a real Kentucky network empty, the water gets old, and pipes are rested one at a time until it is fresher again.
2. Press **Run EPANET now**. Your device simulates ten days of flow, opens a hydrant at every lived-in block and prints its own result next to the stored one.
3. Press **Open an .inp file** and pick any file from `networks/`, or your own. The search runs on your device and ends with a numbered list.
4. Under the list, press **Save as an EPANET file**. It writes the town with the resting pipes closed. One run in EPANET 2.2 gives the water age shown on the page. I checked that for all nine half-empty towns in the EPA's own build. The original files in `networks/` give larger ages, because EPANET takes their water towers for columns of water down to the ground. The section "How the tanks are read" explains it.

## The rules

A closure is kept only if all six hold on every block with people, compared with leaving every pipe open:

| Promise | Test |
|---|---|
| Nobody is cut off | A path of open links joins every lived-in block to a source. One broken pipe cuts off at most a tenth of the lived-in blocks, or no more than it would with every pipe open |
| Pressure holds | Over the last six days of the run no block falls below 30 psi and none rises above 150, the range Kentucky allows. A block that had less than 30 with every pipe open keeps at least 20. A block that was already above 150 gets no higher (within 1%) |
| Fire crews get water | 500 gallons a minute at the block, in a separate run at the busiest hour of the day, with 20 psi left there and at every other lived-in block, wherever that was possible |
| Reserves hold | Hours of stored water are not below the full town's |
| Water gets no older | The average block and the share of blocks past 72 hours are not worse |
| No tank goes stale | Water in each tank in use is under 72 hours old, or no older than it would be with every pipe open. Two runs of the same town differ by a few percent, so 8% is allowed |

Each run covers ten days and averages the last six. Tanks can take months to settle, so every run starts from the age its tanks would settle to: the age of the water coming in plus volume divided by inflow, capped at 60 days.

## Results with half of the blocks empty

| Network | Pipe resting | Water age, every pipe open | Water age, pipes resting | Water age, full town | Blocks past 3 days |
|---|---|---|---|---|---|
| Kentucky system 2 | 39% | 57 h | 55 h | 31 h | 27% to 26% |
| Kentucky system 4 | 34% | 106 h | 92 h | 57 h | 72% to 52% |
| Kentucky system 5 | 35% | 39 h | 30 h | 31 h | 16% to 10% |
| Kentucky system 6 | 33% | 74 h | 45 h | 39 h | 46% to 8% |
| Kentucky system 7 | 28% | 49 h | 46 h | 62 h | 16% to 8% |
| Kentucky system 8 | 14% | 111 h | 84 h | 50 h | 34% to 32% |
| L-Town | 16% | 16 h | 15 h | 7 h | 13% to 13% |
| KL network | 49% | 13 h | 8 h | 7 h | 0% to 0% |
| EPANET example 3 | 32% | 19 h | 16 h | 24 h | 0% to 0% |

In Kentucky 2 and 7 and in L-Town the pipe can rest, but the water age hardly changes. Resting pipe there saves upkeep, not hours.

Water age is the plain average over the lived-in blocks: every block counts once, however much water it uses. My companion project The Half-Empty Town counts every litre once, so its hours differ a little for the same network. 2,570 of the 2,862 lived-in blocks can supply 500 gallons a minute with every pipe open, and all of them still can with the pipes resting.

### How the tanks are read

The files give tank levels from the ground up. One tank of Kentucky 6 has a lowest level of 145 feet and a highest of 165. EPANET takes that for a column of water 165 feet deep. I count the working band between the two levels, and a tenth of the depth below it.

The files themselves speak for this reading. In 17 of the 21 Kentucky tanks the band holds 200,000, 250,000, 500,000 or a million gallons, within 2%. The columns down to the ground would hold 1.7 to 8.2 times as much. So the water is in the band, and what is below it is the tower.

The choice changes the hours a lot. The same method with the whole column counted as water (`node tools/tanks.mjs`) gives:

| Network | Page: every pipe open | Page: resting | Page: full town | Whole column: every pipe open | Whole column: resting | Whole column: full town |
|---|---|---|---|---|---|---|
| Kentucky system 2 | 57 h | 55 h | 31 h | 186 h | 185 h | 101 h |
| Kentucky system 4 | 106 h | 92 h | 57 h | 168 h | 149 h | 100 h |
| Kentucky system 5 | 39 h | 30 h | 31 h | 60 h | 50 h | 47 h |
| Kentucky system 6 | 74 h | 45 h | 39 h | 233 h | 126 h | 117 h |
| Kentucky system 7 | 49 h | 46 h | 62 h | 88 h | 83 h | 118 h |
| Kentucky system 8 | 111 h | 84 h | 50 h | 193 h | 163 h | 131 h |
| L-Town | 16 h | 15 h | 7 h | 16 h | 15 h | 7 h |
| KL network | 13 h | 8 h | 7 h | 13 h | 8 h | 7 h |
| EPANET example 3 | 19 h | 16 h | 24 h | 19 h | 16 h | 26 h |

Read that way the Kentucky ages are 1.5 to 3.3 times as high. The plans were found with my reading, and they still make no town worse. Kentucky 2 gains nothing.

These are settled values. If you open a published file and run it for 40 days from fresh water, the water in the towers is still getting older. Kentucky 6 then goes from 200 to 116 hours, Kentucky 4 from 151 to 136, and Kentucky 2 from 124 to 125, one percent older.

I also tested the obvious shortcut, keeping only the shortest route to every block and closing the rest. It broke at least one promise in all nine networks. Fire flow was lost in all nine, at up to 396 blocks, and pressure fell below 30 psi in eight.

Which blocks empty matters. In six more random draws for Kentucky system 6, 30 to 38% of the pipe could rest and the water got 16 to 42% fresher. The draw used in this project is the second best of the seven.

The price is backup, because a ring can feed a block from two sides. In Kentucky system 6 a break at a random spot now cuts off 0.8 lived-in blocks on average instead of 0.3, and never more than 12 of 249. Not every block gains either. Across the nine plans 262 lived-in blocks fall back under three days and 29 pass it.

I repeated the half-empty results with a newer engine release, EPANET 2.3.5. Eight of the nine networks give the same water age within 1%, keep their pressure and lose no fire flow. Kentucky system 8 does not. In its published file one pump can never start: it waits for tank T-5 to fall below 86 feet, and the lowest level of that tank is 121 feet. With the newer release its other pumps deliver less, and pressure falls below 20 psi at some blocks even with every pipe open. The file needs repair before any plan is used. The two releases also disagree about Kentucky system 5 when it is full.

Ten days is short for a water network, because tanks can take months to settle. I repeated the half-empty results with 40-day runs. In all nine networks the plan is still fresher than doing nothing and pressure still holds. The average water age differs from the ten-day value by 1% in the median case and 11% at most.

Water age is simulated in 15-minute steps. I repeated the half-empty results with one-minute steps. Seven networks change by less than 3%. Kentucky systems 5 and 7 change by up to 12% and 4%, so those two use one-minute steps everywhere in this project.

## A mistake I found in my own test

Until two days before the deadline my fire test added 500 gallons a minute to a block's own demand. EPANET multiplies that demand by the factor of the hour, which is 0.33 at midnight in the Kentucky files, so only 165 gallons were drawn. A check with the EPA's own build of the engine caught it: with a real 500 gallons the finished plans would have taken fire flow from 767 of 1,869 blocks. The hydrant now has a demand entry and a constant pattern of its own, the test runs at the busiest hour and looks at every other lived-in block too, everyday pressure has to stay within 30 to 150 psi instead of just above 20, and one broken pipe may not cut off more than a tenth of the blocks. All plans were searched again. `tools/native.py` repeats the check.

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
node tools/check.mjs ky6     # under a minute
node tools/search.mjs ky6    # a few minutes
node src/build.mjs           # writes index.html
```

The independent check needs Python and one package:

```
pip install wntr
python tools/native.py            # all nine half-empty towns, about a minute
python tools/native.py ky6 0.3    # one town with 30% of its blocks lived in
```

The stored plans are the best of several searches from different starting plans. Who leaves is random with seed 3.

## Limits

* The models are published research files of working systems with names removed. A utility must use its own file.
* Who leaves is random. Real addresses will change the answer.
* It simulates water age, pressure and fire flow. It does not simulate disinfectant, temperature, water hammer or rust stirred up when flow turns round.
* The files do not list valves. Each closure assumes a valve at both ends so the pipe can be shut and drained.
* Fire flow is tested at the lived-in blocks, one at a time, with tanks at the level the file starts from.
* Kentucky's rule speaks of static pressure at the customer's service pipe. The model gives the pressure at the block's point on the main while water flows. The rule also limits how far apart the highest and lowest pressure of one pressure district may be. The files do not show districts, so that is not checked.
* The 500 gallons a minute and 20 psi of the fire test are not Kentucky's numbers. Its rule for fire service asks for 250 gallons a minute for at least two hours. The test draws twice that, but only at one moment, and local fire codes may ask for more. It is one number in `src/core.mjs`. A few blocks that can supply it only in quiet hours may lose that (5 of 2,862 in the half-empty plans).
* The published pumps run at constant power. In Kentucky 4 and 5 every tank is full for some hours a day once half of the use is gone, and the simulated pressure then climbs far above 150 psi, with or without the plan. A real pump would be switched off.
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
