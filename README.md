# Routing Seoul: when a 4.89× speedup disappears

Sehyun Kwon · DCCS309 Algorithms, Korea University · Fall 2026  
Team C2: Sehyun Kwon, Taehyeong Kim and Uijong Jeong

**[Final presentation video (MP4, English, about 20 minutes; KU LMS access required)][video]** · [Team implementation][source] · [Interactive project site][site]

From Gangnam Station to Samseong Station, Dijkstra settled 1,216 intersections. A landmark search settled 42. Both returned **224.857 seconds** of modeled travel time. The driver got no shorter trip; the computer did less work to find it. That [one route][station] made a good case for landmarks. Reusing the same landmarks after the roads slowed down made a much less obvious one.

## The problem: two clocks, one route

One clock belongs to the driver: minimize the sum of edge travel times from source to destination. The other belongs to the routing service: how long does it take to find that minimum? We measured the second clock only after checking the first. A candidate path had to connect the right endpoints using real edges, and its summed cost had to agree with Dijkstra's within floating-point tolerance (`1e-9` relative and absolute). Two different routes can tie. Comparing their vertex lists would reject a correct answer. [Exactness checker][gate] · [Recorded checks][run]

We used [OpenStreetMap][osm] and [OSMnx][osmnx] to build three directed road graphs: Gangnam, Gangnam–Seocho–Songpa and all of Seoul. The Seoul graph has **67,420 vertices and 185,415 directed edges**. Edge time is length divided by assigned speed. Between 94% and 96% of edges lacked a speed tag, so we used estimates by road class. We collected 142 real traffic snapshots, but none at 08:00. Rather than label an estimated morning rush hour as observed traffic, we used synthetic weight changes throughout the congestion experiment. [Graph counts][graphs] · [Decision on the traffic data][traffic]

## Four ways to find the minimum

Enumerating simple paths gave us a small-scale check, not a city-scale router. On a 90-vertex Gangnam subgraph, 4 of 20 queries hit the 10-second limit. Dijkstra's median on those 20 queries was about 22 microseconds. That was a cutoff on our machine, not a 90-vertex limit for every graph. [Final exhaustive-search results][exhaustive]

| Search | What it does | What it costs or assumes |
| --- | --- | --- |
| [Dijkstra][dijkstra-paper] | Settles the next vertex with the smallest known travel time from the source. | No preprocessing; nonnegative edge weights. It also explores roads that lead away from the target. |
| [Geographic A*][astar-paper] | Ranks vertices by time already spent plus straight-line distance to the target divided by the graph's maximum speed. | No landmark tables. The speed must be a valid upper bound, and a fast expressway can make the bound weak on a local street. |
| [Bidirectional Dijkstra][bidir] | Searches forward from the source and backward from the target using reversed edges. | Needs reverse adjacency. The first meeting is not a safe stopping rule: stop when the two minimum queue keys sum to at least the best complete route found. |
| [ALT][alt-paper] | Runs A* with lower bounds derived from shortest-path distances to and from landmarks. | For `k` landmarks on a directed graph, preprocessing needs `2k` Dijkstra runs and stores `2kV` distances. Each query evaluates the bounds. |

## Free flow: what the landmarks bought

We sampled 300 source–target pairs per graph (seed 42), with 100 in each straight-line distance band: under 3 km, 3–10 km and over 10 km. On one Apple M5 Pro running Python 3.14.8, we ran the first five queries as untimed warm-ups for each method. We then timed every query three times, kept its median, and took the median across each band. Speedup is Dijkstra's median divided by the method's median in the **same** scenario. Query times exclude preprocessing. [Benchmark code][bench] · [Machine record][machine]

![Median query time in milliseconds on long Seoul trips. ALT with 16 landmarks goes from 10.1 ms in free flow to 103.1 ms under the synthetic 08:00 profile.][timing-figure]

*Figure 1. Time to compute a route, not time to drive it. The two series use the same 100 Seoul pairs over 10 km. Lower is better. Source: Team C2's [free-flow runs][free-raw] and [synthetic congestion runs][slow-raw].*

In free flow, ALT with 16 landmarks took **10.1 ms** versus **49.4 ms** for Dijkstra: a **4.89× speedup**. On those 100 long Seoul queries, the median number of settled vertices fell from 49,572 to 2,239.5, or 4.5% of Dijkstra’s count. Across all 300 Seoul pairs, ALT's initial lower bound covered 90% of the optimal travel time at the median; geographic A*'s covered 37%. A tighter bound gives the search a reason to skip more roads. [Per-band results][free] · [Measured bounds][tight]

Sixteen landmarks were not always worth it. For long Gangnam queries, four landmarks took 0.54 ms and sixteen took 1.01 ms, even though sixteen settled fewer vertices. On Seoul, the sixteen-landmark tables cost 1.59 s to build and occupied 17.3 MB for the distance arrays alone. Dividing build time by the difference in median query times across **all 300** Seoul pairs gives a break-even estimate of **133 queries**. It is not a threshold for the long-trip band in Figure 1. [Preprocessing measurements][prep]

## Changed weights: still correct does not mean still fast

If no edge gets cheaper, no path gets cheaper. An old bound that was below the shortest travel time is therefore still below the new one: `h_old(v) ≤ d_free(v,t) ≤ d_new(v,t)`. This is why we could reuse the free-flow tables without losing exactness. It says nothing about how *close* the bound remains.

Figure 1 shows the price of that gap. Under the synthetic 08:00 profile, ALT with 16 landmarks settled about 47% as many vertices as Dijkstra, up from 4.5%. It still evaluated up to 16 landmark bounds at each new vertex. Its median rose to **103.1 ms**, against **47.1 ms** for Dijkstra. Bidirectional search, with no heuristic to go stale, took **38.1 ms**. The counts are consistent with the cost of a looser bound; we did not profile the time spent inside the heuristic.

![Failures out of 300 Seoul queries when selected roads were made faster: Dijkstra 0, bidirectional Dijkstra 0, A* 16, ALT with 4 landmarks 155, with 8 landmarks 164 and with 16 landmarks 174.][errors-figure]

*Figure 2. Correctness, not speed. In the negative control we halved travel times on all motorway and trunk edges and on 10% of the remaining edges, without refreshing the bounds. Source: [scenario definition][scenarios] and [Seoul accuracy results][accuracy].*

All six configurations passed all 300 queries in each non-decreasing-weight scenario. Once selected roads became faster than the preprocessing baseline, a previously safe bound could **overestimate** the remaining time. ALT with 16 landmarks failed on 174 of 300 queries in that control. We did not time wrong answers. For a service that cannot guarantee its old lower bounds, I would rebuild them against a valid lower-bound graph or use a search that does not need them.

## Does asking for a new route help the driver?

In a frozen synthetic 08:00 snapshot, switching routes at departure saved a median **2.52%** of modeled travel time versus keeping the free-flow route; 273 of 300 Seoul trips improved. Waiting until the midpoint cut the median whole-trip saving to **0.73%**. No other drivers reacted in that experiment. [Single-vehicle results][reroute]

A separate SUMO experiment let multiple drivers reroute on a **3 × 3 Anyang network**, not on the Seoul graph. With the same Webster signals and normal demand, mean trip time went from 262 s with fixed routes to 281 s when 30% rerouted and 408 s when everyone did. Under heavy demand only 89.2% arrived on fixed routes; elapsed trip time already averaged about 1,626 s, a lower bound. At 30% rerouting all vehicles arrived, averaging 449.5 s. These are five-seed means with assumed demand and signals, not a recommendation that 30% of Seoul drivers should reroute. [Simulation results][sumo]

For repeated long queries on stable weights, I would pay for landmarks. For the changed weights in Figure 1, I would take bidirectional search. Neither choice makes the underlying speed estimates more realistic: the Seoul runs have no turn restrictions, signal delays or traffic changing mid-trip. The question of which route is fastest in real traffic is distinct from which algorithm finds a minimum fastest on this graph.

## My part and how to check the work

My work focused on what counted as evidence: the [OSM graph extraction][pr-osm], the [route checker][pr-check] and [pre-timing correctness gate][pr-gate], the [exhaustive baseline][pr-ex], and the decision [not to use incomplete traffic observations][pr-traffic]. The four-method benchmark and the conclusions above are Team C2's joint work.

- The [query-time CSV](data/query-time.csv) and [accuracy CSV](data/route-accuracy.csv) contain the measurements plotted in `figures/`. Run `node scripts/figures.mjs` from this repository’s root to redraw the charts offline. To check both CSVs and both SVGs against the team’s original `results/` directory, run `node scripts/figures.mjs --from /path/to/results --check`. Neither command reruns the road searches.
- The [team source at commit `dfca65e`][source] contains the routing implementation, tests and frozen CSVs. Rerunning the original benchmark also requires the archived road graph files, which the team distributed separately. [Run log][run] · [Team work log][worklog].

### References

1. E. W. Dijkstra. [“A note on two problems in connexion with graphs.”][dijkstra-paper] *Numerische Mathematik* 1, 269–271 (1959).
2. P. E. Hart, N. J. Nilsson and B. Raphael. [“A Formal Basis for the Heuristic Determination of Minimum Cost Paths.”][astar-paper] *IEEE Transactions on Systems Science and Cybernetics* 4(2), 100–107 (1968).
3. A. V. Goldberg and C. Harrelson. [“Computing the Shortest Path: A* Search Meets Graph Theory.”][alt-paper] *SODA* (2005). The landmark bound used here comes from their directed triangle inequalities.
4. Team C2. [*Same shortest path, lower computing cost*][video]. DCCS309 final presentation, November 2026, especially slides 10–19. Measurements are from the linked project CSVs, not from the papers above. Road network: [© OpenStreetMap contributors, ODbL][osm].

[video]: https://mylms.korea.ac.kr/courses/97892/assignments/262457/submissions/91135?download=6562231
[site]: https://seoul-shortest-paths.vercel.app/
[source]: https://github.com/FIo-g/26-2_Algorithm/tree/dfca65e341ec53f4decb859d0a24129b66e0db3e
[station]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/figures/fig_f_search_space.png
[gate]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/verify.py
[run]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/run_all.log
[osm]: https://www.openstreetmap.org/copyright
[osmnx]: https://osmnx.readthedocs.io/en/stable/
[graphs]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/graph_table.csv
[traffic]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/match_decision.md
[exhaustive]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e1.csv
[dijkstra-paper]: https://doi.org/10.1007/BF01386390
[astar-paper]: https://doi.org/10.1109/TSSC.1968.300136
[bidir]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/bidirectional.py
[alt-paper]: https://www.microsoft.com/en-us/research/wp-content/uploads/2005/01/soda05.pdf
[bench]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/bench.py
[machine]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/machine.txt
[timing-figure]: figures/query-time.svg
[free-raw]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_seoul.csv
[slow-raw]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e3_seoul_timing.csv
[free]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_summary.csv
[tight]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_tightness.csv
[prep]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_alt_prep.csv
[errors-figure]: figures/control-errors.svg
[scenarios]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/congestion.py
[accuracy]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e3_seoul_accuracy.csv
[reroute]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/reroute_gain_seoul_summary.csv
[sumo]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e4_summary.csv
[pr-osm]: https://github.com/FIo-g/26-2_Algorithm/pull/9
[pr-check]: https://github.com/FIo-g/26-2_Algorithm/pull/6
[pr-gate]: https://github.com/FIo-g/26-2_Algorithm/pull/11
[pr-ex]: https://github.com/FIo-g/26-2_Algorithm/pull/13
[pr-traffic]: https://github.com/FIo-g/26-2_Algorithm/pull/21
[worklog]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/docs/ai-usage.md
