const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const os = require('node:os');
const args = process.argv.slice(2);
if (args[0] === '--child') {
  const fixture = JSON.parse(gunzipSync(readFileSync(args[1])));
  const binary = require(args[2]);
  assert.equal(fixture.nodeCount, 31733);
  assert.equal(fixture.edgeCount, 67224);
  const start = performance.now();
  const simulation = binary.createSimulation(Uint32Array.from(fixture.linksFlat), fixture.nodeCount);
  const output = simulation.run(Float64Array.from(fixture.initialState), {...fixture.options,algorithm:'fast'},500,0.001);
  assert.equal(output.ticks, 342);
  assert.equal(output.stoppedByTime,false);
  process.stderr.write(JSON.stringify({ms:performance.now()-start,rssKiB:process.resourceUsage().maxRSS,ticks:output.ticks}));
  process.stdout.write(Buffer.from(output.state.buffer,output.state.byteOffset,output.state.byteLength));
} else {
  const [fixture,...candidates] = args;
  assert.equal(candidates.length,2);
  assert.ok(!process.env.RAYON_NUM_THREADS,'Test actual runner default parallelism');
  let reference;
  const runs=[];
  for (let round=0;round<5;round++) for (const side of round%2?[1,0]:[0,1]) {
    const result=spawnSync(process.execPath,[__filename,'--child',fixture,candidates[side]],{maxBuffer:8*1024*1024,timeout:180000});
    assert.equal(result.status,0,result.stderr?.toString());
    const b=result.stdout;
    assert.equal(b.byteLength,190399*8);
    if(!reference) reference=b;
    let sq=0, denom=0, max=0;
    for(let off=0;off<b.length;off+=8) {
      const v=b.readDoubleLE(off), r=reference.readDoubleLE(off);
      assert.ok(Number.isFinite(v));
      const d=v-r;sq+=d*d;denom+=r*r;max=Math.max(max,Math.abs(d));
    }
    const rms=Math.sqrt(sq/(denom||1)); assert.ok(rms<=1e-8);
    runs.push({round:round+1,side,...JSON.parse(result.stderr),rms,max});
  }
  const med=(side,k)=>runs.filter(x=>x.side===side).map(x=>x[k]).sort((a,b)=>a-b)[2];
  console.log(JSON.stringify({runner:{arch:process.arch,parallelism:os.availableParallelism(),cpu:os.cpus()[0].model},medianMs:[med(0,'ms'),med(1,'ms')],medianRssKiB:[med(0,'rssKiB'),med(1,'rssKiB')],runs},null,2));
}
