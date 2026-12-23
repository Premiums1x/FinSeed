// All portfolio values use integer thousandths of a yuan.
function createReplay(rows, start, principal=100000000) {
  if (!Number.isInteger(start) || start<0 || start>=rows.length-1) throw Error('起点不可用');
  const account = {i:start, start, principal, cash:principal, realized:0,
    pos:[{qty:0,cost:0},{qty:0,cost:0}], trades:[]};
  function totals(at=account.i) {
    const value=account.pos.reduce((s,p,a)=>s+(rows[at][a+1]?p.qty*rows[at][a+1][3]:0),0);
    const capital=account.pos[0].cost+account.pos[1].cost;
    return {value,total:account.cash+value,open:value-capital,pnl:account.cash+value-principal};
  }
  function advance(n=1) {
    if(!Number.isSafeInteger(n)||n<=0) return;
    account.i=Math.min(account.i+n, rows.length-1);
  }
  function order(asset,side,qty) {
    if (account.i>=rows.length-1) throw Error('行情已结束');
    const p=account.pos[asset];
    if(!p || !['buy','sell'].includes(side) || !Number.isSafeInteger(qty) || qty<1) throw Error('请输入有效的整数数量');
    if(side==='sell' && p.qty<qty) throw Error('可卖数量不足');
    if(side==='buy' && qty>Math.floor(account.cash/rows[account.i][asset+1][3])) throw Error('当前可用资金不足');
    // Consume the next interval even if a gap causes rejection. No look-ahead retries.
    advance();
    const price=rows[account.i][asset+1][0], amount=price*qty;
    let profit=null;
    if(side==='buy') {
      if(amount>account.cash) throw Error('下一根开盘价上涨，资金不足，委托未成交');
      p.qty+=qty; p.cost+=amount; account.cash-=amount;
    } else {
      const basis=qty===p.qty?p.cost:Math.round(p.cost*qty/p.qty);
      p.qty-=qty; p.cost-=basis; account.cash+=amount;
      profit=amount-basis; account.realized+=profit;
    }
    const t={i:account.i,asset,side,qty,price,amount,profit,cash:account.cash};
    account.trades.push(t);
    return t;
  }
  function equity() {
    let cash=principal, j=0;
    const q=[0,0],out=[];
    for(let i=start;i<=account.i;i++){
      while(j<account.trades.length&&account.trades[j].i===i) {
        const t=account.trades[j++]; cash=t.cash; q[t.asset]+=t.side==='buy'?t.qty:-t.qty;
      }
      out.push(cash+q[0]*rows[i][1][3]+(rows[i][2]?q[1]*rows[i][2][3]:0)-principal);
    }
    return out;
  }
  return {account,totals,advance,order,equity};
}
