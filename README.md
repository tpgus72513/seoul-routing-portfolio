# Routing Seoul: when a 4.89× speedup disappears

Sehyun Kwon · DCCS309 Algorithms, Korea University · Fall 2026  
Team C2: Sehyun Kwon, Taehyeong Kim and Uijong Jeong

**[Final presentation video (MP4, English, 19:52; KU LMS login required)][video]** · [Team repository][source] · [Interactive project site][site]

Take one query on the Gangnam road graph, from Gangnam Station to Samseong Station. Dijkstra settled 1,216 intersections before it reached the target (a vertex is settled once its final distance is fixed). ALT, an A* search guided by 16 landmarks, settled 42. Both returned the same travel time, 224.857 seconds [10]. The driver's trip is the same and only the computer's work changed. On long trips across Seoul, ALT was 4.89× faster than Dijkstra. When we slowed the roads down and reused the same landmarks, it stayed exact but ran at less than half of Dijkstra's speed. This post explains both results.

## 1. Problem: two costs for one route

A routing service answers the same question all day: what is the fastest way from A to B on this road graph? Two costs are involved. The driver's cost is the travel time of the route, the sum of edge travel times from source to target. The service's cost is the work it takes to find that route: query time and the number of vertices settled. Every method in this post is exact, so they all return the same driver's cost. We compared the second cost and asked three questions.

1. **Free flow.** How much query time and search do A*, bidirectional Dijkstra and ALT save compared with Dijkstra?
2. **Slower roads.** If we reuse the free-flow preprocessing after travel times go up, are the answers still exact, and how much speedup is left?
3. **Rerouting.** When travel times change, how much travel time does a driver save by searching again?

One rule came before any timing. A result counted only if its path started and ended at the right vertices, used only real edges, and cost the same as Dijkstra's answer within a tolerance of `1e-9` (relative and absolute). We compared costs and not vertex lists because two different routes can tie. This is the whole check, from [`verify.py`][gate]:

```python
def check_result(g: Graph, s: int, t: int, ref_dist: float, result, *,
                 rel_tol: float = 1e-9) -> list[str]:
    """Error messages for result = (dist, path, settled); an empty list means it passed."""
    dist, path = result[0], list(result[1])
    if math.isinf(ref_dist):
        if dist != math.inf or path:
            return [f"unreachable target needs (inf, []), got ({dist}, {path[:5]}...)"]
        return []
    errors = []
    if not math.isclose(dist, ref_dist, rel_tol=rel_tol, abs_tol=ABS_TOL):
        errors.append(f"distance {dist!r} != reference {ref_dist!r}")
    if not path:
        return errors + ["empty path for a reachable target"]
    if path[0] != s:
        errors.append(f"path starts at {path[0]}, not {s}")
    if path[-1] != t:
        errors.append(f"path ends at {path[-1]}, not {t}")
    cost = path_cost(g, path)
    if cost is None:
        errors.append("path uses an edge that is not in the graph")
    elif not math.isclose(cost, dist, rel_tol=rel_tol, abs_tol=ABS_TOL):
        errors.append(f"path cost {cost!r} != reported distance {dist!r}")
    return errors
```

The [gate][gate-code] ran this check on all 300 queries of each graph, for Dijkstra, A*, bidirectional Dijkstra and ALT with 4, 8 and 16 landmarks, before the benchmark was allowed to start. The [run log][run] records `ALL EXACT` for the three graphs.

**Data.** We built three directed road graphs from [OpenStreetMap][osm] with [OSMnx][osmnx] [7] and kept the largest strongly connected component of each, so every query has an answer (Figure 1). A vertex is an intersection or the end of a street. An edge is a one-way road segment, and its weight is length divided by speed, in seconds. Weights are never negative, which is the condition Dijkstra needs. Between 94% and 96% of edges had no speed tag. OSMnx fills those with the mean tagged speed of the same road type (30 km/h for a type with no tag at all), so the travel times are estimates. Speed tags above 120 km/h were dropped as mapping errors, for example a residential street tagged 200, because the fastest edge sets the A* bound for the whole graph. [Graph table][graphs] · [Extraction code][osm-code]

We also collected 142 snapshots of measured speeds from Korea's [ITS open API][its] between October 31 and November 3, but the monthly call quota ran out before we had a snapshot at 08:00. We did not use them, and every congestion result below is synthetic. [Decision record][traffic]

| Graph | Vertices | Directed edges | Fastest edge |
| --- | ---: | ---: | ---: |
| Gangnam | 3,144 | 8,420 | 80 km/h |
| Gangnam + Seocho + Songpa | 9,317 | 25,435 | 110 km/h |
| Seoul | 67,420 | 185,415 | 110 km/h |

![Maps of the three road graphs with edges colored by road class: Gangnam, the three districts, and all of Seoul.][graphs-figure]

*Figure 1. The three graphs, each drawn at its own scale, with edges colored by road class. The middle panel, `gss`, is Gangnam + Seocho + Songpa. Drawn by [`fig_g`][fig-g] from the extracted graphs.*

## 2. Solutions: one naive search and four exact ones

**The naive search.** Exhaustive search lists every simple path from source to target and keeps the cheapest. It is correct, but the number of paths grows too fast. A grid of n × n intersections has 12 corner-to-corner simple paths for n = 3, 184 for n = 4 and 8,512 for n = 5 by our own count, and 1,262,816 for n = 6 according to [OEIS A007764][oeis] [9]. Experiment E1 grows strongly connected subgraphs outward from Gangnam Station and runs 20 random queries on each size with a 10-second limit (Figure 2). On every query it finished, exhaustive search returned Dijkstra's cost. At 88 vertices its median time was 1.1 s. At 90 vertices the median was 5.6 s and 4 of 20 queries hit the limit, while Dijkstra's median on the same 20 queries was about 22 microseconds. These sizes are what we observed on these subgraphs and on the benchmark machine of Section 3.1. They are not a general bound. [E1 results][exhaustive] · [E1 code][e1-code] · [Search code][ex-code]

![Time per query against subgraph size on a log scale. Exhaustive search rises from about 2 microseconds at 10 vertices to the 10-second limit at 90 vertices, while Dijkstra's median stays under 30 microseconds.][exhaustive-figure]

*Figure 2. Exhaustive search against Dijkstra on Gangnam subgraphs. Small dots are single exhaustive queries, lines join the medians at each size, and the cross marks the first size where a query hit the 10-second limit. Sizes jump, for example from 29 to 44, when one added vertex joins two strongly connected parts. Drawn by [`fig_a`][fig-a] from [`results/e1.csv`][exhaustive].*

**Four exact searches.** V is the number of vertices, E the number of edges and k the number of landmarks.

| Search | Idea | Exact when | Cost |
| --- | --- | --- | --- |
| [Dijkstra][dijkstra-paper] [1] | Settle vertices in order of travel time from the source. | Edge weights are nonnegative. | No preprocessing. O((V + E) log V) with a binary heap [5]. It searches in every direction. |
| [Geographic A*][astar-paper] [2] | Order vertices by time so far plus a lower bound on the rest: straight-line distance to the target divided by the fastest edge speed in the graph. | No edge is faster than that speed. | Same worst case as Dijkstra. One great-circle distance for every heap push. |
| [Bidirectional Dijkstra][bidir] | Search forward from the source and backward from the target over reversed edges. | Weights are nonnegative, and the search stops only when the two smallest queue keys sum to at least the best full route found so far. Stopping at the first vertex both sides settle can return a wrong path. | Same worst case. Needs reverse adjacency lists. |
| [ALT][alt-paper] [3] | A* with a lower bound built from shortest-path distances to and from k landmarks. | No edge time falls below its value at preprocessing. | 2k + 1 Dijkstra runs before any query and 2kV stored distances. Each vertex the search reaches costs one bound over all k landmarks. |

For one landmark L, the ALT bound is `h(v) = max(d(L,t) - d(L,v), d(v,L) - d(t,L), 0)`, and the search uses the largest value over all landmarks. Each term is a triangle inequality. Going from L to v and then to t cannot beat the shortest way from L to t, so `d(v,t) ≥ d(L,t) - d(L,v)`. Roads are one-way and distances are not symmetric, which is why ALT keeps one table from each landmark and one table to each landmark [3]. Our landmarks are picked farthest-first: each new one maximizes its smallest round-trip distance to those already chosen. One extra Dijkstra run from a random vertex picks the first. [ALT code][alt-code]

**How the field solves it.** Public routing engines sit further along the same trade-off between preprocessing and flexibility. [OSRM][osrm] has two pipelines, Contraction Hierarchies (CH) and Multi-Level Dijkstra (MLD), and its README recommends MLD by default. [GraphHopper][graphhopper] offers a speed mode (CH), a hybrid mode built on landmarks, and a flexible mode that runs Dijkstra or A* without any index [6]. The survey by Bast et al. [4] benchmarks on a Western Europe graph with 18.0 million vertices. Dividing the query times in its Table 1 gives 1.82× over Dijkstra for bidirectional Dijkstra, about 1,330× for Customizable Route Planning (CRP) and about 19,955× for CH. Our four methods cover the two cheaper groups, no preprocessing and landmarks. We did not build CH or CRP.

## 3. Demo results

### 3.1 Free flow: what the landmarks bought

We sampled 300 source-target pairs per graph with seed 42, 100 in each straight-line distance band: under 3 km, 3 to 10 km and over 10 km. All query timings come from one Apple M5 Pro running Python 3.14.8. The first five queries were run once per method as untimed warm-ups. Then every query was timed three times and its median kept, and each band is summarized by the median over its 100 queries. Speedup is Dijkstra's median divided by the method's median in the same scenario. Query times exclude preprocessing. [Benchmark code][bench] · [Machine record][machine]

![Four maps of the Gangnam graph for the same query. Settled vertices: Dijkstra 1,216, A* 305, bidirectional Dijkstra 592, ALT with 16 landmarks 42.][space-figure]

*Figure 3. The query from the introduction on the Gangnam graph. Blue dots are settled vertices and the red line is the shortest path. Figure by Taehyeong Kim, drawn by [`fig_f`][fig-code].*

Figure 3 is one example, and the statistics follow. On Seoul queries over 10 km, ALT with 16 landmarks took **10.1 ms** against **49.4 ms** for Dijkstra, a **4.89× speedup**. The median number of settled vertices fell from 49,572 to 2,239.5, which is 4.5% of Dijkstra's count. Settled vertices do not depend on the machine, so we report them next to every time. [Per-band results][free]

The speedup follows the tightness of the bound. Over all 300 Seoul pairs, the 16-landmark bound at the source covered 90% of the true travel time at the median. Geographic A*'s bound covered 37%. Seoul's fastest edge is 110 km/h, an expressway speed, so straight-line distance divided by that speed says little about a trip on ordinary streets. The survey reports the same for travel-time weights: "the corresponding bounds are poor, and the performance gain is small or non-existent" ([4], Section 2.2). [Bound tightness][tight]

Two results go against the idea that a smarter search is always faster. On the two smaller graphs, A* was slower than Dijkstra on long queries (0.69×). It settled only about 14% fewer vertices and paid for a distance computation at every push. More landmarks were also not always faster: on long Gangnam queries, four landmarks took 0.54 ms and sixteen took 1.01 ms, although sixteen settled fewer vertices (231 against 293). We did not profile where the time went, so the per-vertex cost is our reading of these counts.

### 3.2 Slower roads: still exact, no longer fast

Suppose every edge time stays at or above its value at preprocessing. Then no path gets cheaper, so `h(v) ≤ d_free(v,t) ≤ d_new(v,t)` and the stored bound is still a lower bound. The same holds edge by edge, `h(u) - h(v) ≤ w_free(u,v) ≤ w_new(u,v)`, so the bound stays consistent and A* still settles each vertex at its final distance [2]. This is why the free-flow tables can be reused without losing exactness.

The measurements agree. In four scenarios where no edge gets faster, all six configurations (Dijkstra, bidirectional Dijkstra, A*, and ALT with 4, 8 and 16 landmarks) returned the exact cost on all 300 Seoul queries. The scenarios are synthetic 03:00, 08:00 and 18:00 profiles, where 03:00 leaves the weights unchanged, and a random 30% of edges at twice the travel time. [Scenario definitions][scenarios] · [Accuracy results][accuracy]

Being exact says nothing about how close the bound stays to the true time, and Figure 4 shows what that cost.

![Median query time in milliseconds on long Seoul trips, free flow and synthetic 08:00. Dijkstra 49.4 and 47.1, A* 44.9 and 57.5, bidirectional Dijkstra 40.8 and 38.1, ALT with 16 landmarks 10.1 and 103.1.][timing-figure]

*Figure 4. Median time to compute a route for the same 100 Seoul pairs over 10 km apart, in free flow and under the synthetic 08:00 profile. Source: Team C2's [free-flow runs][free-raw] and [congestion runs][slow-raw].*

The 08:00 profile multiplies edge times by 1.2 to 2.0 depending on road class. Under it, ALT with 16 landmarks settled about 47% as many vertices as Dijkstra, up from 4.5%, and each of those vertices still cost a bound over all 16 landmarks. Its median rose to **103.1 ms** against **47.1 ms** for Dijkstra, which is 0.457× Dijkstra's speed. Bidirectional search has no bound to go stale and took **38.1 ms** (1.24×).

A short calculation shows why the bound loosened. Every edge became at least 1.2× slower, so every shortest travel time grew by at least 1.2× while the stored bound stayed the same. A bound that covered 90% of the free-flow time can cover at most 0.90 / 1.2 = 75% of the new one. We did not measure tightness under congestion or profile the time inside the heuristic, so this explanation of the slowdown is a deduction from the counts.

The control scenario breaks the assumption on purpose. Travel time is halved on every motorway and trunk edge and on a random 10% of the remaining edges, and the old bounds are reused. A stored bound can now exceed the true remaining time, and a search that trusts it can stop at a route that is too long (Figure 5).

![Wrong answers out of 300 Seoul queries in the control scenario: Dijkstra 0, bidirectional Dijkstra 0, A* 16, ALT with 4 landmarks 155, with 8 landmarks 164 and with 16 landmarks 174.][errors-figure]

*Figure 5. Wrong answers out of 300 Seoul queries in the control scenario. Source: [scenario definition][scenarios] and [Seoul accuracy results][accuracy].*

A* returned a wrong cost on 16 of 300 queries and ALT on 155 to 174, with a relative error of up to 54% for ALT with 16 landmarks. Dijkstra and bidirectional search use no bound and stayed exact. The control only demonstrates the failure, so we did not time it.

### 3.3 Rerouting: does searching again help the driver?

Take one vehicle and a frozen snapshot of the synthetic 08:00 profile. Switching to the new shortest route at departure saved a median **2.52%** of modeled travel time compared with keeping the free-flow route, and 273 of 300 Seoul trips improved. If the slowdown starts only when the vehicle is halfway along its route, rerouting from there saved a median **0.73%** of the whole trip. In this experiment no other driver reacts and the traffic does not keep changing. [Single-vehicle results][reroute]

A separate experiment in the [SUMO][sumo-site] traffic simulator [8] let many vehicles reroute at once on a 3 × 3 intersection network in Anyang, which is a different network from the Seoul graph. Equipped vehicles recomputed their route every 60 seconds. With Webster fixed-time signals and normal demand, mean travel time went from 262 s with fixed routes to 281 s when 30% of vehicles could reroute and 408 s when all of them could. Under heavy demand the result reversed. With fixed routes only 89.2% of vehicles arrived within the five simulated hours, so their mean of 1,626 s is a lower bound. With 30% rerouting every vehicle arrived and the mean was 449.5 s. These are means over five seeds with assumed signal times and demand. The Webster green times were computed from the original routes, which may favor fixed routes. [Simulation results][sumo]

## 4. Trade-offs

| Choice | What it costs | What it buys | Where it stops paying |
| --- | --- | --- | --- |
| No preprocessing (Dijkstra, bidirectional Dijkstra) | The slowest queries: 49.4 ms and 40.8 ms on long Seoul trips | New edge weights can be used at once and nothing goes stale | Many repeated queries on stable weights |
| Geographic A* | A distance computation at every push | 1.10× on long Seoul trips | Small graphs (0.69× on long trips), and any graph whose fastest edge is far above typical speeds |
| ALT with 16 landmarks | 1.59 s of preprocessing and 17.3 MB of distance arrays on Seoul | 4.89× on long free-flow trips | Fewer than about 133 queries; slowed roads (0.457× under the 08:00 profile); any edge faster than at preprocessing (wrong answers) |
| More landmarks | Preprocessing time, memory and per-vertex work all grow with k | Fewer settled vertices | Small graphs: k = 4 beat k = 16 on Gangnam |

The break-even count is preprocessing time divided by the gap between Dijkstra's and ALT's median query times over all 300 Seoul pairs. It comes to about 29 queries for k = 4, 60 for k = 8 and 133 for k = 16, and it depends on the machine and the query mix. The 17.3 MB counts only the 2 × 16 × 67,420 stored distances at 8 bytes each. [Preprocessing measurements][prep]

## 5. Conclusion

The best method depends on graph size, trip length and whether travel times have changed since preprocessing.

- For repeated long queries on stable weights, I would pay for landmarks: 1.59 s and 17.3 MB once, then 4.89× on each long Seoul query.
- A bound is worth only as much as its tightness. On Seoul the straight-line bound covered 37% of the true time and bought 1.10× on long trips. On long queries in the two smaller graphs it cut the search by only about 14%, and A* ran slower than Dijkstra (0.69×).
- Exact and fast are separate questions. The reused bounds stayed exact under every slowdown, yet ALT with 16 landmarks fell to 0.457× Dijkstra's speed. For weights that have moved that far I would use bidirectional search or rebuild the landmarks.
- If any edge can become faster than it was at preprocessing, the old bounds must not be reused. ALT was wrong on up to 174 of 300 queries.
- Searching again is not always better for drivers. One vehicle saved 2.52%, and in SUMO rerouting helped only when the fixed routes jammed.

**Did it match the field?** In direction, yes. From published tables, bidirectional Dijkstra is 1.82× faster than Dijkstra on Western Europe ([4], Table 1), and ALT with 16 landmarks is 15.91× faster on a road graph with 6.7 million vertices and distance weights ([3], Table 2). We measured 1.21× to 1.90× for bidirectional Dijkstra across the three distance bands and 4.89× for ALT on Seoul. The graphs, edge weights, languages and machines differ, so we compare direction only.

**Limits.** Speeds are class estimates, and congestion is synthetic and static. Everything ran in one Python implementation on one machine, so ratios mean more than absolute times. The Seoul runs have no turn restrictions, signals or interacting vehicles, and the SUMO test is a 3 × 3 network with assumed signals and demand.

**Next.** Collect measured speeds around 03, 08 and 18 h within the API quota. Move to time-dependent shortest paths, where an edge's time depends on when you enter it. Build CH and CRP so the comparison with public engines can be about magnitude. Study who gains and who loses when many vehicles reroute.

## 6. Who did what, and how to check it

I was responsible for the evidence side of the project: the [OSM graph extraction][pr-osm], the [route checker][pr-check], the [exactness gate that runs before any timing][pr-gate], the [exhaustive baseline][pr-ex], [experiment E1 and Figure 2][pr-e1], the [graph table and Figure 1][pr-data], the [ITS speed collector][pr-collect], and the decision [not to use the incomplete traffic snapshots][pr-traffic]. Taehyeong Kim was responsible for the graph core, Dijkstra, A*, bidirectional search, the benchmark harness, the free-flow and single-vehicle rerouting experiments and the SUMO runs. Uijong Jeong was responsible for ALT, the congestion scenarios, the changed-weights experiment and the literature comparison. Figures 3, 4 and 5 show their measurements. The conclusions are the team's.

This repository holds the post and what is needed to redraw its charts:

- `figures/`: the five figures. `graphs.png`, `exhaustive.png` and `search-space.png` are copies of `fig_g_graphs.png`, `fig_a_exhaustive.png` and `fig_f_search_space.png` from the [team repository at commit `dfca65e`][source], drawn by [`src/routing/figures.py`][fig-code].
- `data/`: the [query-time CSV](data/query-time.csv) and [accuracy CSV](data/route-accuracy.csv) behind Figures 4 and 5.
- `scripts/figures.mjs`: run `node scripts/figures.mjs` from the repository root to redraw Figures 4 and 5 offline. `node scripts/figures.mjs --from /path/to/results --check` compares both CSVs and both charts with the team's frozen `results/` directory. Neither command reruns the searches.

The team repository holds the routing code, the tests and the frozen result CSVs. Rerunning the benchmark also needs the road graph files, which the team shared separately. [Run log][run]

**Generative AI.** Team C2 used Claude Code, OpenAI Codex and Claude for code drafts, checks and presentation drafts. AI use is recorded task by task in the team's [AI usage log][ai-log] (in Korean), with what each member checked. For this post I used an AI assistant (Aside) to draft and edit the text from our slides and result files, and to write the chart script for Figures 4 and 5. The numbers in this post were checked against the frozen CSVs linked next to them.

## References

1. E. W. Dijkstra. ["A note on two problems in connexion with graphs."][dijkstra-paper] *Numerische Mathematik* 1, 269-271 (1959).
2. P. E. Hart, N. J. Nilsson and B. Raphael. ["A Formal Basis for the Heuristic Determination of Minimum Cost Paths."][astar-paper] *IEEE Transactions on Systems Science and Cybernetics* 4(2), 100-107 (1968).
3. A. V. Goldberg and C. Harrelson. ["Computing the Shortest Path: A* Search Meets Graph Theory."][alt-paper] *Proceedings of the 16th Annual ACM-SIAM Symposium on Discrete Algorithms (SODA)*, 156-165 (2005).
4. H. Bast, D. Delling, A. Goldberg, M. Müller-Hannemann, T. Pajor, P. Sanders, D. Wagner and R. F. Werneck. ["Route Planning in Transportation Networks."][bast] arXiv:1504.05140v1 (2015).
5. T. H. Cormen, C. E. Leiserson, R. L. Rivest and C. Stein. *Introduction to Algorithms*, 4th ed. MIT Press (2022), Section 22.3.
6. Project OSRM. [osrm-backend README][osrm]. GraphHopper. [Routing documentation][graphhopper]. Both accessed December 2026.
7. G. Boeing. ["Modeling and Analyzing Urban Networks and Amenities with OSMnx."][osmnx-paper] *Geographical Analysis* 57(4), 567-577 (2025). Road network data: [© OpenStreetMap contributors, ODbL][osm].
8. P. A. Lopez et al. ["Microscopic Traffic Simulation using SUMO."][sumo-paper] *2018 21st International Conference on Intelligent Transportation Systems (ITSC)*, 2575-2582.
9. OEIS Foundation. [Sequence A007764][oeis], *The On-Line Encyclopedia of Integer Sequences*. Accessed December 2026.
10. Team C2. [*Same shortest path, lower computing cost*][video]. DCCS309 final presentation video, November 2026. All measurements in this post come from the project CSVs linked in the text.

[video]: https://mylms.korea.ac.kr/courses/97892/assignments/262457/submissions/91135?download=6562231
[site]: https://seoul-shortest-paths.vercel.app/
[source]: https://github.com/FIo-g/26-2_Algorithm/tree/dfca65e341ec53f4decb859d0a24129b66e0db3e
[gate]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/verify.py#L32-L54
[gate-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/scripts/check_exact.py
[run]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/run_all.log
[osm]: https://www.openstreetmap.org/copyright
[osmnx]: https://osmnx.readthedocs.io/en/stable/
[osmnx-paper]: https://doi.org/10.1111/gean.70009
[osm-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/osm.py
[its]: https://www.its.go.kr/opendata/
[graphs]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/graph_table.csv
[traffic]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/match_decision.md
[graphs-figure]: figures/graphs.png
[fig-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/figures.py
[fig-g]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/figures.py#L542-L581
[fig-a]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/figures.py#L467-L507
[oeis]: https://oeis.org/A007764
[exhaustive]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e1.csv
[e1-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/experiments/e1.py
[ex-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/exhaustive.py
[exhaustive-figure]: figures/exhaustive.png
[dijkstra-paper]: https://doi.org/10.1007/BF01386390
[astar-paper]: https://doi.org/10.1109/TSSC.1968.300136
[bidir]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/bidirectional.py
[alt-paper]: https://www.microsoft.com/en-us/research/wp-content/uploads/2005/01/soda05.pdf
[alt-code]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/alt.py
[bast]: https://arxiv.org/abs/1504.05140v1
[osrm]: https://github.com/Project-OSRM/osrm-backend/blob/master/README.md
[graphhopper]: https://github.com/graphhopper/graphhopper/blob/master/docs/core/routing.md
[bench]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/bench.py
[machine]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/machine.txt
[space-figure]: figures/search-space.png
[free]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_summary.csv
[tight]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_tightness.csv
[scenarios]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/src/routing/congestion.py
[accuracy]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e3_seoul_accuracy.csv
[timing-figure]: figures/query-time.svg
[free-raw]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_seoul.csv
[slow-raw]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e3_seoul_timing.csv
[errors-figure]: figures/control-errors.svg
[reroute]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/reroute_gain_seoul_summary.csv
[sumo-site]: https://eclipse.dev/sumo/
[sumo-paper]: https://doi.org/10.1109/ITSC.2018.8569938
[sumo]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e4_summary.csv
[prep]: https://github.com/FIo-g/26-2_Algorithm/blob/dfca65e341ec53f4decb859d0a24129b66e0db3e/results/e2_alt_prep.csv
[pr-osm]: https://github.com/FIo-g/26-2_Algorithm/pull/9
[pr-check]: https://github.com/FIo-g/26-2_Algorithm/pull/6
[pr-gate]: https://github.com/FIo-g/26-2_Algorithm/pull/11
[pr-ex]: https://github.com/FIo-g/26-2_Algorithm/pull/13
[pr-e1]: https://github.com/FIo-g/26-2_Algorithm/pull/14
[pr-data]: https://github.com/FIo-g/26-2_Algorithm/pull/22
[pr-collect]: https://github.com/FIo-g/26-2_Algorithm/pull/5
[pr-traffic]: https://github.com/FIo-g/26-2_Algorithm/pull/21
[ai-log]: https://github.com/FIo-g/26-2_Algorithm/blob/main/docs/ai-usage.md
