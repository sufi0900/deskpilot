'use strict';

const MILESTONE_THRESHOLDS = [10, 25, 50, 80, 100];

function evaluateWaitHeartbeat({ stageName = 'File transfer', bytesDone = 0, bytesTotal = 0, itemsDone = 0, itemsTotal = 0, elapsedMs = 0 }) {
  let percent = 0;
  if (bytesTotal > 0) {
    percent = Math.min(100, Math.max(0, Math.round((bytesDone / bytesTotal) * 100)));
  } else if (itemsTotal > 0) {
    percent = Math.min(100, Math.max(0, Math.round((itemsDone / itemsTotal) * 100)));
  }
  const activeWaiting = percent < 100;
  const milestone = [...MILESTONE_THRESHOLDS].reverse().find(m => percent >= m) || 0;
  const narrationUr = percent >= 100
    ? `Bas ${stageName} 100% complete ho gayi! Ab agle step par ja rahe hain.`
    : percent >= 80
      ? `Abhi ${stageName} ho rahi hai — ${percent}% ho gaya, bas complete hone wali hai.`
      : percent >= 50
        ? `Abhi ${stageName} jari hai — ${percent}% ho gaya hai.`
        : `Abhi ${stageName} ho rahi hai — ${percent}% ho gaya, main wait kar raha hoon.`;

  return {
    stage_name: stageName,
    percent,
    milestone,
    active_waiting: activeWaiting,
    disconnect_prevented: true,
    elapsed_ms: elapsedMs,
    narration_ur: narrationUr,
    narration_en: percent >= 100
      ? `${stageName} is 100% complete. Advancing to the next step.`
      : `${stageName} in progress (${percent}%) — waiting actively without timeout.`
  };
}

module.exports = {
  MILESTONE_THRESHOLDS,
  evaluateWaitHeartbeat
};
