/**
 * Rebuild the portfolio charts offline with Node's standard library.
 *   node scripts/figures.mjs                          # draw from data/*.csv
 *   node scripts/figures.mjs --check                  # compare without writing
 *   node scripts/figures.mjs --from ../team/results   # rebuild data and charts
 *   node scripts/figures.mjs --from ../team/results --check
 *
 * Source: FIo-g/26-2_Algorithm, dfca65e341ec53f4decb859d0a24129b66e0db3e.
 * Use the top-level results/e2_seoul.csv, results/e3_seoul_timing.csv and
 * results/e3_seoul_accuracy.csv, not the preliminary Windows measurements.
 * See src/routing/{bench.py,congestion.py,experiments/e3.py,verify.py} in that
 * commit for timing, scenario definitions and the route correctness check.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = 'FIo-g/26-2_Algorithm@dfca65e341ec53f4decb859d0a24129b66e0db3e';
const timingFiles = { free: 'e2_seoul.csv', synth08: 'e3_seoul_timing.csv' };
const accuracyFile = 'e3_seoul_accuracy.csv';
// Hash after normalizing CRLF to LF, so platform line endings do not matter.
const digests = {
  'e2_seoul.csv': 'a04a1786556a134d717326cba95a2b1608b9d637fd6f701e91509ac03760521b',
  'e3_seoul_timing.csv': '8c961944e78f0d966aefa19035fc0cef9a4dc1749b142f3036a454afa2397d08',
  'e3_seoul_accuracy.csv': 'fc9fa5e50f183be2dee8b41ba6a506317186ec9cc168e3e202d22c21bbaeb9bb',
};
const names = { dijkstra:'Dijkstra', astar:'A*', bidir:'Bidirectional Dijkstra',
                alt4:'ALT (k = 4)', alt8:'ALT (k = 8)', alt16:'ALT (k = 16)' };
const timeOrder = ['dijkstra','astar','bidir','alt16'];
const errorOrder = ['dijkstra','bidir','astar','alt4','alt8','alt16'];
const safe = ['synth03','synth08','synth18','random30'];
const timeCSV = 'data/query-time.csv', accuracyCSV = 'data/route-accuracy.csv';
const timeFields = ['scenario','algorithm','n_queries','median_query_ms','median_settled_vertices'];
const accuracyFields = ['scenario','algorithm','n_queries','n_wrong'];

// The pinned CSVs contain only unquoted symbols and decimal numbers.
function parse(text) {
  const [header,...lines] = text.trimEnd().split(/\r?\n/);
  assert(!text.includes('"'), 'Unexpected quoted data in an unquoted numeric CSV');
  const keys = header.split(',');
  assert.equal(new Set(keys).size,keys.length,'Duplicate CSV column');
  return lines.map(line => {
    const cells = line.split(',');
    assert.equal(cells.length,keys.length,'Unexpected CSV field count');
    return Object.fromEntries(keys.map((k,i) => [k,cells[i]]));
  });
}
function encode(fields,rows) {
  return [fields.join(','), ...rows.map(row => fields.map(k => row[k]).join(','))].join('\n')+'\n';
}
function median(values) {
  assert(values.length && values.every(x => Number.isFinite(x) && x >= 0),'Invalid median input');
  const s = values.slice().sort((a,b) => a-b), h = s.length >>> 1;
  return s.length % 2 ? s[h] : (s[h-1]+s[h])/2;
}
function fromUpstream(dir) {
  function readPinned(file) {
    const text = readFileSync(join(dir,file),'utf8').replace(/\r\n/g,'\n');
    assert.equal(createHash('sha256').update(text).digest('hex'),digests[file],
      `${file} is not the pinned final benchmark from ${source}`);
    return parse(text);
  }
  const times = [], errors = [];
  let referenceIds;
  for (const [scenario,file] of Object.entries(timingFiles)) {
    const cohort = readPinned(file).filter(r => r.graph === 'seoul' && r.scenario === scenario &&
                                           r.kind === 'full' && r.bin === '>10km');
    for (const algorithm of timeOrder) {
      const rows = cohort.filter(r => r.algo === algorithm);
      const ids = rows.map(r => r.qid).sort();
      assert.equal(rows.length,100,`Expected 100 long queries for ${scenario}/${algorithm}`);
      assert.equal(new Set(ids).size,100,'Duplicate query ID');
      if (referenceIds) assert.deepEqual(ids,referenceIds,'Unmatched query cohorts');
      else referenceIds = ids;
      // Each time_s already holds the median of three runs of that query.
      times.push({scenario, algorithm, n_queries:rows.length,
        median_query_ms:(1000*median(rows.map(r => Number(r.time_s)))).toFixed(9),
        median_settled_vertices:median(rows.map(r => Number(r.settled)))});
    }
  }
  const accuracy = readPinned(accuracyFile).filter(r => r.graph === 'seoul');
  for (const scenario of [...safe,'control']) for (const algorithm of errorOrder) {
    const rows = accuracy.filter(r => r.scenario === scenario && r.algo === algorithm);
    assert.equal(rows.length,1,`Missing or duplicate accuracy row for ${scenario}/${algorithm}`);
    errors.push({scenario,algorithm,n_queries:Number(rows[0].n),n_wrong:Number(rows[0].n_wrong)});
  }
  return [encode(timeFields,times),encode(accuracyFields,errors)];
}
function index(rows,scenarios,order,kind) {
  assert.equal(rows.length,scenarios.length*order.length,`Unexpected ${kind} row count`);
  const map = new Map(rows.map(r => [`${r.scenario}/${r.algorithm}`,r]));
  for (const s of scenarios) for (const a of order) {
    const key = `${s}/${a}`, r = map.get(key);
    assert(r,`Missing ${kind} data for ${key}`);
    assert.equal(+r.n_queries,kind === 'timing' ? 100 : 300,`Wrong sample size for ${key}`);
    if (kind === 'timing') {
      assert(Number.isFinite(+r.median_query_ms) && +r.median_query_ms > 0,`Invalid time for ${key}`);
      assert(Number.isFinite(+r.median_settled_vertices) && +r.median_settled_vertices > 0,
        `Invalid number of settled vertices for ${key}`);
    } else {
      assert(r.n_wrong !== '' && Number.isInteger(+r.n_wrong) && +r.n_wrong >= 0 && +r.n_wrong <= +r.n_queries,
        `Invalid error count for ${key}`);
      if (s !== 'control') assert.equal(+r.n_wrong,0,`Unexpected incorrect result in ${key}`);
    }
  }
  return (s,a) => map.get(`${s}/${a}`);
}

const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ink = '#172c3a', muted = '#425a68', grid = '#d7e0e5';
const blue = '#135673', rust = '#93421c', plum = '#86435c';
const text = (x,y,v,size=16,color=ink,weight=400,anchor='start') =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${esc(v)}</text>`;
const box = (x,y,w,h,fill,rx=0) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const x0 = 209, plot = 583;
function axis(max,step,top,bottom) {
  const parts = [];
  for (let v=0;v<=max;v+=step) {
    const x = (x0+plot*v/max).toFixed(2);
    parts.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="${v===0?'#91a4b0':grid}"/>`,
      text(x,bottom+20,v,14,muted,400,'middle'));
  }
  return parts;
}
function svg(height,title,desc,body,defs='') {
  return [`<svg xmlns="http://www.w3.org/2000/svg" width="880" height="${height}" viewBox="0 0 880 ${height}" role="img" aria-labelledby="title" aria-describedby="desc" lang="en" xml:lang="en">`,
    `<title id="title">${esc(title)}</title>`,`<desc id="desc">${esc(desc)}</desc>`,defs,
    `<g aria-hidden="true" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">`,
    `<rect x="1" y="1" width="878" height="${height-2}" rx="12" fill="#ffffff" stroke="#d4dfe5"/>`,
    ...body,'</g>','</svg>',''].filter((line,i,all) => line !== '' || i === all.length-1).join('\n');
}
function timingFigure(row) {
  const ms = (s,a) => +row(s,a).median_query_ms;
  const max = Math.ceil(Math.max(...timeOrder.flatMap(a => [ms('free',a),ms('synth08',a)]))/20)*20;
  const desc = `Median wall time in milliseconds for the same 100 full Seoul queries with endpoints over 10 km apart, free flow then synthetic 08:00. ${timeOrder.map(a => `${names[a]}: ${ms('free',a).toFixed(1)} and ${ms('synth08',a).toFixed(1)} ms`).join('; ')}. Lower is faster. Bars start at zero. Each query time is the median of three runs, excluding preprocessing. Sources: ${source}, results/e2_seoul.csv and results/e3_seoul_timing.csv.`;
  const b = [text(28,30,'SEOUL  /  QUERY TIME',13,muted,700),
    text(28,66,"ALT loses its lead under synthetic congestion",29,ink,700),
    text(28,91,'Median wall time, in milliseconds. Same 100 endpoint pairs over 10 km apart; lower is better.',16,muted),
    box(x0,110,24,13,blue,2),text(x0+32,122,'Free flow (upper bar)',15,ink,500),
    box(439,110,24,13,'url(#hatch)',2),text(471,122,'Synthetic 08:00 (lower bar)',15,ink,500),
    ...axis(max,20,140,347)];
  timeOrder.forEach((a,i) => {
    const y = 150+i*51;
    b.push(text(x0-16,y+20,names[a],16,ink,600,'end'));
    for (const [j,s] of ['free','synth08'].entries()) {
      const value=ms(s,a), w=plot*value/max, by=y+j*17;
      b.push(box(x0,by,w.toFixed(2),13,j?'url(#hatch)':blue,2),
             text((x0+w+8).toFixed(2),by+12,value.toFixed(1),15,ink,600));
    }
  });
  b.push(text(x0,392,'Median full-query time (ms)',16,muted,600),
    text(28,426,'Each query was run three times. Landmark preprocessing is not part of the query time.',15,muted));
  const pattern = `<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${rust}"/><path d="M-2 2L2 -2M0 8L8 0M6 10L10 6" stroke="#ffffff" stroke-opacity="0.36" stroke-width="1.5"/></pattern></defs>`;
  return svg(447,'Median full-query time in Seoul: free flow versus synthetic 08:00',desc,b,pattern);
}
function accuracyFigure(row) {
  const desc = `Wrong route results among 300 full Seoul queries per method in the speed-up control: ${errorOrder.map(a => `${names[a]} ${row('control',a).n_wrong}`).join('; ')}. The benchmark checks the route cost against Dijkstra and verifies the returned path. The control halves travel time on all motorway and trunk edges, including links, and a seeded sample of 10% of the remaining edges. The old free-flow bounds are reused. For each of the four non-faster scenarios (03:00 unchanged, 08:00, 18:00 and random 30% slowdown), every method had 0 incorrect results out of 300. Source: ${source}, results/e3_seoul_accuracy.csv; control definition: src/routing/congestion.py.`;
  const b=[text(28,30,'SEOUL  /  CORRECTNESS',13,muted,700),
    text(28,66,'Reusing an old lower bound can give the wrong cost',28,ink,700),
    text(28,91,'Speed-up control: travel time was halved on every motorway and trunk edge and on 10% of the rest.',16,muted),
    ...axis(300,50,110,332)];
  errorOrder.forEach((a,i) => {
    const value=+row('control',a).n_wrong, y=121+i*35.5, w=plot*value/300;
    b.push(text(x0-16,y+14,names[a],16,ink,600,'end'));
    if (value) b.push(box(x0,y,w.toFixed(2),17,plum,2));
    b.push(text((x0+w+8).toFixed(2),y+14,value,16,ink,650));
  });
  b.push(text(x0,378,'Incorrect results out of 300 queries',16,muted,600),
    box(22,395,836,61,'#edf5f3',6),
    text(38,420,'When no edge got faster: 0 wrong out of 300 for every method in each scenario.',16,'#174b46',650),
    text(38,442,'Checked at synthetic 03:00 (unchanged), 08:00, 18:00, and in the random 30% slowdown.',15,'#254f4c'));
  return svg(469,'Incorrect results out of 300 Seoul queries in the speed-up control',desc,b);
}

try {
  let upstream, check=false;
  for (let i=2;i<process.argv.length;i++) {
    const arg=process.argv[i];
    if (arg === '--check' && !check) check=true;
    else if (arg === '--from' && !upstream && process.argv[i+1] && !process.argv[i+1].startsWith('--'))
      upstream=resolve(process.argv[++i]);
    else throw Error('Usage: node scripts/figures.mjs [--from PATH/TO/results] [--check]');
  }
  const [t,a]=upstream ? fromUpstream(upstream) : [timeCSV,accuracyCSV].map(f => readFileSync(join(root,f),'utf8'));
  const times=index(parse(t),['free','synth08'],timeOrder,'timing');
  const accuracy=index(parse(a),[...safe,'control'],errorOrder,'accuracy');
  const files = [...(upstream?[[timeCSV,t],[accuracyCSV,a]]:[]),
    ['figures/query-time.svg',timingFigure(times)],['figures/control-errors.svg',accuracyFigure(accuracy)]];
  for (const [relative,content] of files) {
    const path=join(root,relative);
    if (check) {
      if (readFileSync(path,'utf8').replace(/\r\n/g,'\n') !== content) throw Error(`${relative} is out of date`);
    } else {
      mkdirSync(dirname(path),{recursive:true}); writeFileSync(path,content);
    }
    console.log(`${check?'Verified':'Wrote'} ${relative}`);
  }
} catch (e) { console.error(e.message); process.exitCode=1; }
