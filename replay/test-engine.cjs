// node replay/test-engine.cjs after building the standalone file
const fs=require('node:fs');
const assert=require('node:assert/strict');
const page=fs.readFileSync(__dirname+'/FinSeed-Replay.html','utf8');
const rows=JSON.parse(page.split('const rows=')[1].split(';')[0]);
const create=Function(fs.readFileSync(__dirname+'/engine.js','utf8')+';return createReplay')();
assert.equal(rows.length,5040);
for(let i=1;i<rows.length;i++)assert(rows[i][0]>rows[i-1][0]);
const sim=create(rows,0), a=sim.account;
assert.throws(()=>sim.order(0,'sell',1));
assert.throws(()=>sim.order(0,'buy',1000000));
assert.throws(()=>sim.order(0,'buy',0.5));
assert.equal(a.i,0);
let gaps=0;
for(let i=1;i<rows.length;i++){
 const s=(i>>1)%2;
 const p=a.pos[s];
 if(i%5===0&&p.qty)sim.order(s,'sell',Math.max(1,Math.floor(p.qty/2)));
 else if(p.qty<10)sim.order(s,'buy',2);
 else sim.advance();
 assert.equal(a.i,i);
 const v=sim.totals();
 assert(a.cash>=0&&p.cost>=0);
 assert.equal(v.open+a.realized,v.pnl);
 assert.equal(v.pnl,v.total-a.principal);
 if(i%100===0)assert.equal(v.pnl,sim.equity().at(-1));
 if(rows[i][1][0]>rows[i-1][1][3]){
   const gap=create(rows,i-1,rows[i-1][1][3]);
   assert.throws(()=>gap.order(0,'buy',1));
   assert.equal(gap.account.i,i);
   assert.equal(gap.account.trades.length,0);
   assert.equal(gap.account.cash,gap.account.principal);
   gaps++;
 }
}
assert.equal(sim.equity().at(-1),sim.totals().pnl);
assert.throws(()=>sim.order(0,'buy',1));
for(const t of a.trades)assert.equal(t.price,rows[t.i][t.asset+1][0]);
console.log({bars:rows.length, trades:a.trades.length, rejectedGaps:gaps});
