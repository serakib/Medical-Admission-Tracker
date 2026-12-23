/**
 * Account-wide accuracy weighted by answered questions, not by test count.
 * Legacy local snapshots without correct/wrong counts retain the prior fallback.
 */
export function calculateAggregateAccuracy(history) {
  const rows = Array.isArray(history) ? history : [];
  if (!rows.length) return 0;
  let correctTotal = 0;
  let answeredTotal = 0;
  const hasCompleteCounts = rows.every(attempt => {
    const correctValue = attempt?.correctCount ?? attempt?.correct ?? attempt?.reviewData?.correctCount;
    const wrongValue = attempt?.wrongCount ?? attempt?.wrong ?? attempt?.reviewData?.wrongCount;
    if (correctValue == null || wrongValue == null) return false;
    const correct = Number(correctValue);
    const wrong = Number(wrongValue);
    if (!Number.isFinite(correct) || !Number.isFinite(wrong) || correct < 0 || wrong < 0) return false;
    correctTotal += correct;
    answeredTotal += correct + wrong;
    return true;
  });
  if (hasCompleteCounts && answeredTotal > 0) return (correctTotal / answeredTotal) * 100;
  return rows.reduce((sum, attempt) => sum + (parseFloat(attempt?.accuracy) || 0), 0) / rows.length;
}
