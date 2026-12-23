'use strict';
// Shared review maths. Loaded by the page and by verify.cjs so the numbers on
// screen and the numbers under test come from the same code.
// Prices and amounts are integer thousandths of a yuan.
(function (root) {
  function bar(rows, index) {
    return rows[index][1];
  }

  // Shares a plan budget can buy at the real entry price, rounded down.
  function planShares(principalMills, planPercent, entryPriceMills) {
    if (!(planPercent > 0) || !(entryPriceMills > 0)) return 0;
    return Math.floor(principalMills * planPercent / 100 / entryPriceMills);
  }

  // Recompute one round with fixed entry and exit prices and a chosen quantity.
  // buyIndex / sellIndex are the bar indices consumed by the two orders.
  // The position is held through the close of every bar from buyIndex up to
  // sellIndex - 1; the exit happens at the open of sellIndex.
  function roundMetrics(rows, options) {
    const quantity = options.quantity;
    const entry = options.entryPriceMills;
    const exit = options.exitPriceMills == null ? null : options.exitPriceMills;
    const principal = options.principalMills;
    const buyIndex = options.buyIndex;
    const sellIndex = options.sellIndex == null ? null : options.sellIndex;
    const lastHeld = sellIndex == null ? options.lastIndex : sellIndex - 1;

    const buyAmountMills = quantity * entry;
    const buyBarCloseMills = bar(rows, buyIndex)[3];
    const positionAtBuyCloseMills = quantity * buyBarCloseMills;
    // One entry per round, so cash after the buy is principal minus the buy
    // amount. Position weight at that close is measured against total assets,
    // while the buy amount is measured against the starting principal.
    const totalAtBuyCloseMills = principal - buyAmountMills + positionAtBuyCloseMills;

    let minClosePnlMills = null;
    let minCloseAt = null;
    let minCloseIndex = null;
    for (let i = buyIndex; i <= lastHeld; i++) {
      const pnl = quantity * (bar(rows, i)[3] - entry);
      if (minClosePnlMills === null || pnl < minClosePnlMills) {
        minClosePnlMills = pnl;
        minCloseAt = rows[i][0];
        minCloseIndex = i;
      }
    }

    const lastCloseMills = bar(rows, lastHeld)[3];
    return {
      quantity: quantity,
      entryPriceMills: entry,
      exitPriceMills: exit,
      buyAmountMills: buyAmountMills,
      buyWeightPercent: buyAmountMills / principal * 100,
      buyBarCloseMills: buyBarCloseMills,
      positionAtBuyCloseMills: positionAtBuyCloseMills,
      totalAtBuyCloseMills: totalAtBuyCloseMills,
      weightAtBuyClosePercent: positionAtBuyCloseMills / totalAtBuyCloseMills * 100,
      minClosePnlMills: minClosePnlMills,
      minCloseAt: minCloseAt,
      minCloseIndex: minCloseIndex,
      heldBars: sellIndex == null ? lastHeld - buyIndex + 1 : sellIndex - buyIndex,
      openPnlMills: quantity * (lastCloseMills - entry),
      lastHeldAt: rows[lastHeld][0],
      lastHeldCloseMills: lastCloseMills,
      realizedMills: exit == null ? null : quantity * (exit - entry),
      realizedPercent: exit == null ? null : quantity * (exit - entry) / principal * 100
    };
  }

  root.FinSeedReview = { planShares: planShares, roundMetrics: roundMetrics };
})(typeof window !== 'undefined' ? window : globalThis);
