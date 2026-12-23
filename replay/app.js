'use strict';
const $=id=>document.getElementById(id);
const keys=['贵州茅台','沪深300ETF'], codes=['600519','510300'], units=['股','份'];
const red='#df4355',green='#00896d',gray='#647981',ink='#19353b',blue='#497ee0',amber='#d88919';
const paths={
 help:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2 M12 17h.01',
 info:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0 M12 11v5 M12 7h.01',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M3 10h18 M8 3v4 M16 3v4',
 next:'M5 5l10 7-10 7z M19 5v14',skip:'M5 6l6 6-6 6 M13 6l6 6-6 6',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',x:'M5 5l14 14M19 5L5 19',
 reset:'M3 5v6h6 M3 11a9 9 0 1 1 2 7',
 play:'M6 4L19 12 6 20Z',pause:'M6 5h3v14H6z M15 5h3v14h-3z',
 box:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 5l9 5',
 list:'M6 4h12v16H6z M9 8h6M9 12h6M9 16h3'
};
function icon(k,size=16){return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('[data-i]').forEach(n=>n.outerHTML=icon(n.dataset.i));
const last=rows.length-1,initial=65,storeKey='finseed/replay/v1/'+rows[0][0]+'/'+rows[last][0];
let engine=createReplay(rows,initial), acct=engine.account, asset=0, side='buy',tab=0,timer=0,toastTimer=0;
let zoom=innerWidth<620?1:2,hover=null,mean5=true,mean20=true;
const windows=[16,32,64,96,144];
const each=(selector,fn)=>document.querySelectorAll(selector).forEach(fn);
const nfmt=(x,d=2)=>x.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const money=x=>nfmt(x/1000,Math.abs(x)%10===0?2:3);
const signed=x=>(x>0?'+':'')+money(x);
const pct=x=>(x>0?'+':'')+x.toFixed(2)+'%';
const tint=x=>x>0?'up':x<0?'dn':'';
const fmt=(x,a=asset)=>(x/1000).toFixed(2+a);
const quote=(a=asset,i=acct.i)=>rows[i][a+1][3];
const ended=()=>acct.i===last;
const text=(id,v)=>$(id).textContent=v;
function notify(v){clearTimeout(toastTimer);text('toast',v);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3300)}
function persist(){
 try{
   localStorage.setItem(storeKey,JSON.stringify({start:acct.start,i:acct.i,asset,trades:acct.trades.map(t=>[t.i,t.asset,t.side,t.qty])}));
 }catch{ text('storage',' 此浏览器无法保存进度。') }
}
function restore(){
 try{
   const data=JSON.parse(localStorage.getItem(storeKey));if(!data)return;
   const copy=createReplay(rows,data.start);
   for(const [i,a,s,q] of data.trades){
     if(!Number.isInteger(i)||i<=copy.account.i||i>last||![0,1].includes(a))throw Error();
     copy.advance(i-copy.account.i-1);copy.order(a,s,q);
   }
   if(!Number.isInteger(data.i)||data.i<copy.account.i||data.i>last||![0,1].includes(data.asset))throw Error();
   copy.advance(data.i-copy.account.i); engine=copy; acct=engine.account;asset=data.asset;
 }catch{ text('storage',' 未能恢复本地进度。') }
}
const days=rows.map((r,i)=>i%48===0?i:null).filter(i=>i!==null);
$('date').innerHTML='<option value="'+initial+'">默认 · '+rows[initial][0]+'</option>'+days.map(i=>'<option value="'+i+'">'+rows[i][0]+'</option>').join('');
function moving(i,n){
 if(i<n-1)return null;
 let sum=0;for(let j=i-n+1;j<=i;j++)sum+=quote(asset,j);return sum/n;
}
function canvas(id){
 const el=$(id),w=el.clientWidth,h=el.clientHeight,r=Math.min(devicePixelRatio||1,3);
 if(!w||!h)return;
 if(el.width!==Math.round(w*r)||el.height!==Math.round(h*r)){el.width=Math.round(w*r);el.height=Math.round(h*r)}
 const g=el.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);
 g.font='11px "Segoe UI","Microsoft YaHei", sans-serif';g.lineJoin='round';g.textBaseline='middle';
 function line(x,y,u,v,color,width=1,dash=[]){g.beginPath();g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);g.moveTo(x,y);g.lineTo(u,v);g.stroke();g.setLineDash([])}
 function label(str,x,y,align='left',color=gray){g.fillStyle=color;g.textAlign=align;g.fillText(str,x,y)}
 function rect(x,y,u,v,color){g.fillStyle=color;g.fillRect(x,y,u,v)}
 return {w,h,g,line,label,rect}
}
function draw(){
 const ctx=canvas('chart');if(!ctx)return;
 const {w,h,g,line,label,rect}=ctx, small=w<520;
 const n=windows[zoom],end=acct.i,from=Math.max(0,end-n+1);
 const top=14,bottom=h-26,base=bottom-Math.round(h*.24),right=w-(asset?49:60),dx=(right-4)/n;
 const x=i=>4+(i-from+.5)*dx;
 const bars=rows.slice(from,end+1).map(r=>r[asset+1]);
 const avgs=[[5,mean5,amber],[20,mean20,blue]].filter(a=>a[1]).map(([period,,color])=>[bars.map((_,k)=>moving(from+k,period)),color]);
 const peak=Math.max(...bars.map(r=>r[1])),low=Math.min(...bars.map(r=>r[2])),volume=Math.max(1,...bars.map(r=>r[4]));
 const levels=[peak,low,...avgs.flatMap(a=>a[0].filter(v=>v!==null))];
 const pos=acct.pos[asset],cost=pos.qty?pos.cost/pos.qty:0;
 let max=Math.max(...levels),min=Math.min(...levels),pad=Math.max((max-min)*.145,asset?2:50);
 max+=pad;min-=pad;
 const y=v=>top+(max-v)/(max-min)*(base-top);
 const lastY=y(quote()),color=quote()>=rows[end][asset+1][0]?red:green;
 for(let j=0;j<=4;j++){
  const price=max-(max-min)*j/4,cy=y(price);
  line(0,cy,right,cy,'#e5ebed',1,[3,3]);
  if(Math.abs(cy-lastY)>16)label(fmt(price),w-2,cy,'right');
 }
 line(0,bottom,right,bottom,'#e7edef');
 const volScale=asset?1e8:1e4;
 label(asset?'成交量（亿份）':'成交量（万股）',0,base+13);
 label(nfmt(volume/volScale,2),w-2,base+23,'right');
 const dates=new Set();
 for(let k=0;k<bars.length;k++){
  const i=from+k,[o,hi,lo,c,v]=bars[k],mid=x(i),col=c>o?red:c<o?green:gray,bw=Math.max(1,Math.min(17,dx*.67));
  if(i%48===0&&k){line(mid-dx/2,top,mid-dx/2,bottom,'#ccdada',1,[4,4])}
  line(mid,y(hi),mid,y(lo),col,1.2);rect(mid-bw/2,Math.min(y(o),y(c)),bw,Math.max(1.4,Math.abs(y(o)-y(c))),col);
  const vh=v/volume*(bottom-base-21);
  rect(mid-bw/2,bottom-vh,bw,vh,col+'88');
 }
 const ticks=small?3:Math.min(7,Math.floor(right/102));
 for(let j=0;j<ticks;j++){
  const i=from+Math.round((n-1)*j/(ticks-1)); if(i>end)continue;
  const d=rows[i][0],first=!dates.has(d.slice(0,10));dates.add(d.slice(0,10));
  label(first?d.slice(5,10).replace('-','/')+' '+d.slice(11):d.slice(11),j===0?0:j===ticks-1?right:x(i),bottom+15,j===0?'left':j===ticks-1?'right':'center');
 }
 for(const [vals,col] of avgs){
   g.beginPath();g.strokeStyle=col;g.lineWidth=1.45;
   vals.forEach((a,k)=>{if(a!==null)g.lineTo(x(k+from),y(a))});g.stroke()
 }
 if(cost>=min&&cost<=max){
   const py=y(cost);
   line(0,py,right,py,'#546d7e',1,[4,4]);
   rect(1,py-8,80,16,'#f0f4f7');label('成本 '+fmt(cost),4,py,'left','#405569')
 }
 line(0,lastY,right,lastY,color,.9,[3,3]);
 rect(right,lastY-9,w-right,18,color);label(fmt(quote()),(right+w)/2,lastY,'center','white');
 for(const t of acct.trades){
   if(t.i<from||t.asset!==asset)continue;
   const buy=t.side==='buy',col=buy?red:green,mid=x(t.i),bar=rows[t.i][asset+1];
   const py=buy?y(bar[2])+13:y(bar[1])-13;
   g.beginPath();g.fillStyle=col;g.arc(mid,py,8,0,2*Math.PI);g.fill();label(buy?'买':'卖',mid,py,'center','white');
 }
 let i=end;
 if(hover&&hover.x<=right&&hover.x>=4){
   i=Math.min(end,from+Math.floor((hover.x-4)/dx));
   line(x(i),top,x(i),bottom,'#6b8292',1,[3,3]);
   if(hover.y>=top&&hover.y<=base){
     line(0,hover.y,right,hover.y,'#6b8292',1,[3,3]);
     rect(right,hover.y-9,w-right,18,ink);label(fmt(max-(hover.y-top)/(base-top)*(max-min)),(right+w)/2,hover.y,'center','white');
   }
 }
 const [o,hi,lo,c,v]=rows[i][asset+1];
 $('ohlc').innerHTML=['开','高','低','收','量'].map((s,k)=>'<span>'+s+' <b>'+(k<4?fmt([o,hi,lo,c][k]):nfmt(v/volScale,2)+(asset?' 亿份':' 万股'))+'</b></span>').join('');
 text('crossTime',rows[i][0].slice(5));
 for(const p of [5,20]){const m=moving(i,p);text('ma'+p,'MA'+p+(m!==null?' '+fmt(m):''))}
}
function showEquity(){
 const ctx=canvas('equity');if(!ctx)return;
 const {w,h,g,line,label}=ctx,values=engine.equity();
 const hi=Math.max(0,...values),lo=Math.min(0,...values),extra=Math.max((hi-lo)*.12,1000);
 const y=v=>10+(hi+extra-v)/(hi-lo+extra*2)*(h-38),x=i=>5+i/Math.max(1,values.length-1)*(w-98);
 for(const v of new Set([hi,0,lo])){const py=y(v);line(0,py,w-90,py,'#c9d7db',1,[4,4]);if(v===0||Math.abs(py-y(0))>14)label(signed(v),w-1,py,'right')}
 g.beginPath();values.forEach((v,i)=>g.lineTo(x(i),y(v)));g.lineWidth=2;g.strokeStyle='#007663';g.stroke();
 g.lineTo(x(values.length-1),y(0));g.lineTo(x(0),y(0));g.fillStyle='#00766312';g.fill();
 label(rows[acct.start][0].slice(5),0,h-10);label(rows[acct.i][0].slice(5),w-1,h-10,'right');
}
function table(cols,body){
 return '<div class="tablewrap"><table><thead><tr>'+cols.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map((v,i)=>'<td data-title="'+cols[i]+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
}
function gain(n,base){return '<span class="'+tint(n)+'">'+signed(n)+(base?'<br>'+pct(n/base*100):'')+'</span>'}
function ledger(){
 const active=acct.pos.filter(p=>p.qty).length;
 text('nPos',active);text('nTrades',acct.trades.length);
 each('[data-tab]',b=>select(b,+b.dataset.tab===tab));
 const host=$('ledger'),prev=host.firstChild?.scrollTop||0;
 if(tab===0){
  const list=acct.pos.flatMap((p,a)=>{
   if(!p.qty)return [];
   const value=p.qty*quote(a);
   return [['<button data-pick="'+a+'">'+keys[a]+'</button><small>'+codes[a]+'</small>',p.qty.toLocaleString('en-US')+units[a],fmt(p.cost/p.qty,a),fmt(quote(a),a),money(value),gain(value-p.cost,p.cost),'<button data-exit="'+a+'">卖出</button>']]
  });
  host.innerHTML=active?table(['标的','持仓数量','成本价','现价','市值（元）','浮动盈亏','操作'],list):'<div class="empty">'+icon('box',26)+'<span>暂无持仓，买入后可在这里查看成本和盈亏。</span></div>';
  each('[data-exit]',b=>b.onclick=()=>{switchTo(+b.dataset.exit,'sell');$('qty').focus({preventScroll:true});$('submit').scrollIntoView({block:'nearest'})});
  each('[data-pick]',b=>b.onclick=()=>switchTo(+b.dataset.pick,'buy'));
 }else if(tab===1){
  const list=acct.trades.slice().reverse().map(t=>[rows[t.i][0],keys[t.asset],t.side==='buy'?'<span class="up">买入</span>':'<span class="dn">卖出</span>',fmt(t.price,t.asset),t.qty+units[t.asset],money(t.amount),t.profit===null?'·':gain(t.profit),money(t.cash)]);
  host.innerHTML=list.length?table(['K 线结束时间','标的','方向','成交价','数量','成交额','已实现盈亏','剩余资金'],list):'<div class="empty">'+icon('list',26)+'还没有成交记录</div>';
 }else{
  host.innerHTML='<div id="equityBox"><div class="between"><span class="muted">累计收益（元）</span>'+gain(engine.totals().pnl)+'</div><canvas id="equity" aria-label="累计收益曲线"></canvas></div>';showEquity();
 }
 if(tab!==2&&host.firstChild)host.firstChild.scrollTop=prev;
}
function select(btn,on){btn.classList.toggle('on',on);btn.setAttribute('aria-pressed',String(on))}
function limit(){return side==='buy'?Math.floor(acct.cash/quote()):acct.pos[asset].qty}
function quantity(){const v=$('qty').value;return /^\d{1,9}$/.test(v)?Number(v):0}
function changeAmount(v){$('qty').value=String(Math.max(0,v));ticket()}
function ticket(){
 const buy=side==='buy',p=acct.pos[asset],u=units[asset],max=limit(),qty=quantity(),delta=p.qty*quote()-p.cost;
 select($('buy'),buy);select($('sell'),!buy);
 text('ticker',keys[asset]+' · '+codes[asset]);text('spot','¥ '+fmt(quote()));
 text('qtyLabel','委托数量（'+u+'）');text('limit',(buy?'可买 ':'可卖 ')+max.toLocaleString('en-US')+' '+u);
 text('held',p.qty.toLocaleString('en-US')+' '+u);text('floating',signed(delta));$('floating').className=tint(delta);
 text('amount','¥ '+money(qty*quote()));text('submit',ended()?'回放已结束':(buy?'买入 ':'卖出 ')+keys[asset]);
 $('submit').classList.toggle('sell',!buy);
 const err=ended()?'':!max?(buy?'可用资金不足':'当前没有可卖持仓'):!qty?'请输入正整数':qty>max?(buy?'超出可用资金':'超出持仓数量'):'';
 text('error',err);$('submit').disabled=ended()||!!err;
 $('increase').disabled=qty>=max||ended();$('decrease').disabled=!qty||ended();
 each('[data-f]',b=>b.disabled=!max||ended());
}
function playUI(){
 $('play').innerHTML=icon(timer?'pause':'play')+(timer?'暂停':ended()?'已结束':'播放');
 $('play').disabled=$('step').disabled=ended();
 $('jump').disabled=acct.i>=last-47;
 text('runstate',timer?'回放中':ended()?'已结束':'已暂停');$('runstate').classList.toggle('playing',!!timer);
}
function paint(){
 hover=null;
 const v=engine.totals(),q=quote(),open=acct.i-acct.i%48,prev=open?quote(asset,open-1):rows[0][asset+1][0];
 const delta=q-prev;
 text('total',money(v.total));text('cash',money(acct.cash));text('market',money(v.value));
 $('pnl').innerHTML=signed(v.pnl)+'<small>'+pct(100*v.pnl/acct.principal)+'</small>';$('pnl').className=tint(v.pnl);
 text('realized',signed(acct.realized));$('realized').className=tint(acct.realized);
 text('clock',rows[acct.i][0]);
 text('price',fmt(q));$('price').className=tint(delta);
 text('change',(delta>0?'+':'')+fmt(delta)+'  '+pct(delta/prev*100));$('change').className=tint(delta);
 $('change').title=open?'较上一交易日收盘':'首日按开盘价计算';
 each('[data-asset]',b=>select(b,+b.dataset.asset===asset));
 $('minus').disabled=zoom>=windows.length-1;$('plus').disabled=zoom===0;
 if(ended()){
   pause();text('endInfo','本局结束 · 成交 '+acct.trades.length+' 笔，累计收益 '+signed(v.pnl)+' 元，收益率 '+pct(v.pnl/acct.principal*100)+'。持仓按末根收盘价估值。可重新开局。');
 }
 $('endInfo').hidden=!ended();
 playUI();draw();ticket();ledger();
}
function pause(){clearInterval(timer);timer=0;playUI()}
function step(n=1){engine.advance(n);paint();persist()}
function play(){if(ended())return;if(timer){pause();return}timer=setInterval(()=>step(),1000/Number($('speed').value));playUI()}
function defaultQty(){return side==='buy'?Math.min(limit(),asset?1000:10):limit()}
function switchTo(a,s){
 pause();asset=a;side=s;$('qty').value=defaultQty();paint();persist()
}
$('play').onclick=play;
$('speed').onchange=()=>{if(timer){pause();play()}};
$('step').onclick=()=>{pause();step()};
$('jump').onclick=()=>{pause();step(48-acct.i%48)};
$('buy').onclick=()=>switchTo(asset,'buy');$('sell').onclick=()=>switchTo(asset,'sell');
each('[data-asset]',b=>b.onclick=()=>switchTo(+b.dataset.asset,'buy'));
each('[data-tab]',b=>b.onclick=()=>{tab=+b.dataset.tab;ledger()});
$('qty').onfocus=()=>{pause();$('qty').select()};
$('qty').oninput=ticket;
$('increase').onclick=()=>{pause();changeAmount(Math.min(limit(),quantity()+(asset?100:1)))};
$('decrease').onclick=()=>{pause();changeAmount(Math.max(0,quantity()-(asset?100:1)))};
each('[data-f]',b=>b.onclick=()=>{pause();changeAmount(Math.max(1,Math.floor(limit()*Number(b.dataset.f))))});
$('submit').onclick=()=>{
 pause();
 try{
   const t=engine.order(asset,side,quantity());
   notify((side==='buy'?'已买入 ':'已卖出 ')+keys[asset]+' '+t.qty+units[asset]+' · 成交价 '+fmt(t.price)+(t.profit===null?'':' · 盈亏 '+signed(t.profit)+' 元'));
   tab=side==='sell'?1:0;$('qty').value=defaultQty();
 }catch(e){notify(e.message)}
 paint();persist()
};
$('minus').onclick=()=>{zoom++;paint()};$('plus').onclick=()=>{zoom--;paint()};
$('ma5').onclick=()=>{mean5=!mean5;select($('ma5'),mean5);draw()};
$('ma20').onclick=()=>{mean20=!mean20;select($('ma20'),mean20);draw()};
function inspect(e){const b=$('chart').getBoundingClientRect();hover={x:e.clientX-b.left,y:e.clientY-b.top};draw()}
$('chart').onpointermove=inspect;$('chart').onpointerdown=inspect;
$('chart').onpointerleave=()=>{hover=null;draw()};
$('rules').onclick=()=>{pause();$('ruleDlg').showModal()};
$('restart').onclick=()=>{pause();$('date').value=initial;$('restartDlg').showModal()};
each('[data-close]',b=>b.onclick=()=>b.closest('dialog').close());
$('fresh').onclick=()=>{
 engine=createReplay(rows,Number($('date').value));acct=engine.account;tab=0;$('restartDlg').close();switchTo(0,'buy');notify('新一局已开始 · 100,000 虚拟元')
};
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||e.target.matches('select,input')||e.ctrlKey||e.altKey||e.metaKey)return;
 if(e.code==='Space'&&!e.target.matches('button:focus-visible')){e.preventDefault();play()}
 if(e.code==='ArrowRight'){e.preventDefault();pause();step()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
restore();$('qty').value=defaultQty();paint();
new ResizeObserver(()=>{draw();if(tab===2)showEquity()}).observe($('chart').parentElement);
