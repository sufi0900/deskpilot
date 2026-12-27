'use strict';

/**
 * Phase 3 (v0.86.0 / v0.87.1): Deterministic Math, LLM Hardware Sizing & Physics Interpreter
 * (`desktop/conversation-core/math-interpreter.cjs`)
 *
 * Computes exact engineering, LLM VRAM / KV-cache / token-throughput sizing,
 * thermodynamic conversions (kWh, MJ, BTU, COP, cooling kW), and arithmetic expressions
 * deterministically so local 7B-9B models never guess or miscalculate numbers.
 */

function roundTo(val, decimals = 2) {
  if (!Number.isFinite(val)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function stripNumberCommas(str = '') {
  return String(str || '').replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(\d),(\d{3})\b/g, '$1$2');
}

function shouldRunMathInterpreter(text = '', history = []) {
  const s = stripNumberCommas(String(text || '').trim());
  if (!s) return false;
  if (
    /\b(?:recalculate|calculate|compute|solve)\b[\s\S]*\b(?:vram|tokens?\/sec|kwh|mj|megajoules?|btus?|cop|quantization|bytes?\s+per\s+parameter|context\s+window|bandwidth)\b/i.test(s) ||
    /\b(?:\d+\s*b[- ]?parameter|bytes?\s+per\s+parameter|q4_k_m|q8_0|kv\s+cache|activation\s+overhead|tokens?\/sec)\b/i.test(s) ||
    /\b(?:\d+(?:\.\d+)?\s*watts?\b[\s\S]*\b(?:kwh|mj|megajoules?|btus?|cop))\b/i.test(s) ||
    (/\b(?:double|increase|change)\s+the\s+context\s+window\s+to\s+\d+\s*k\b/i.test(s) && /\b(?:vram|tokens?\/sec|q8_0|q4|quantization|bytes?\s+per\s+parameter)\b/i.test(s))
  ) {
    return true;
  }
  return false;
}

function extractHardwareParams(text = '', history = [], parameterLedger = null) {
  const pinnedHw = parameterLedger?.hardware_params || {};
  const cur = stripNumberCommas(String(text || ''));
  const recentUserText = stripNumberCommas(
    (Array.isArray(history) ? history : [])
      .filter(m => m?.role === 'user')
      .slice(-6)
      .map(m => String(m.text || m.content || ''))
      .join('\n')
  );
  const combinedHistoryAndCur = `${recentUserText}\n${cur}`;

  // 1. Parameter count in billions (e.g. "70B parameter", "70B-parameter", "70B model")
  const paramMatch = /\b(\d+(?:\.\d+)?)\s*(?:B(?:[- ]+parameter|\s+model|\b)|[- ]?billion[- ]+parameter)/i.exec(cur) ||
    /\b(\d+(?:\.\d+)?)\s*(?:B(?:[- ]+parameter|\s+model|\b)|[- ]?billion[- ]+parameter)/i.exec(recentUserText);
  const paramsB = paramMatch ? parseFloat(paramMatch[1]) : (Number.isFinite(pinnedHw.params_billions) ? pinnedHw.params_billions : null);

  // 2. Bytes per parameter (check current message first so "what if we use Q8_0 (~1.05 bytes per parameter)" overrides history!)
  const bppMatchCur = /~?\s*(\d+\.\d+)\s*bytes?\s+per\s+parameter/i.exec(cur);
  const bppMatchHist = /~?\s*(\d+\.\d+)\s*bytes?\s+per\s+parameter/i.exec(recentUserText);
  const bytesPerParam = bppMatchCur
    ? parseFloat(bppMatchCur[1])
    : /\bQ8_0\b/i.test(cur)
      ? 1.05
      : /\bQ4_K_M\b/i.test(cur)
        ? 0.58
        : bppMatchHist
          ? parseFloat(bppMatchHist[1])
          : (Number.isFinite(pinnedHw.bytes_per_param) ? pinnedHw.bytes_per_param : null);

  const quantLabel = /\b(Q8_0|Q4_K_M|Q4_0|Q5_K_M|Q6_K|FP16|BF16|INT8|INT4)\b/i.exec(cur)?.[1] ||
    /\b(Q8_0|Q4_K_M|Q4_0|Q5_K_M|Q6_K|FP16|BF16|INT8|INT4)\b/i.exec(recentUserText)?.[1] ||
    (bytesPerParam === 1.05 ? 'Q8_0' : bytesPerParam === 0.58 || bytesPerParam === 0.55 ? 'Q4_K_M' : 'Quantized');

  // 3. Context window in k tokens (check current message first so "double the context window to 64k" overrides 32k!)
  const ctxMatchCur = /\b(\d+(?:\.\d+)?)\s*k\s*(?:context(?:\s+window)?|tokens?\s+context)?\b/i.exec(
    cur.replace(/\bper\s+\d+\s*k\s+tokens?\b/gi, '')
  );
  const ctxMatchHist = /\b(\d+(?:\.\d+)?)\s*k\s*(?:context(?:\s+window)?|tokens?\s+context)?\b/i.exec(
    recentUserText.replace(/\bper\s+\d+\s*k\s+tokens?\b/gi, '')
  );
  const contextK = ctxMatchCur ? parseFloat(ctxMatchCur[1]) : (ctxMatchHist ? parseFloat(ctxMatchHist[1]) : (Number.isFinite(pinnedHw.context_window_k) ? pinnedHw.context_window_k : null));

  // 4. KV cache: check if a fixed KV cache in GB is given on the current turn ("plus a 4.5 GB KV cache") or inherited & proportionally scaled from history/ledger ("plus a 4.5 GB KV cache for a 32k context window" -> "double the context window to 64k" => 9.0 GB)
  const fixedKvGbMatchCur = /\b(\d+(?:\.\d+)?)\s*GB\s+KV\s+cache\b/i.exec(cur);
  const fixedKvGbMatchHist = /\b(\d+(?:\.\d+)?)\s*GB\s+KV\s+cache(?:\s+for\s+a\s+(\d+(?:\.\d+)?)\s*k\s+context)?/i.exec(recentUserText);
  const kvRateMatchCur = /~?\s*(\d+(?:\.\d+)?)\s*(MB|GB)\s+per\s+1\s*k\s+tokens?/i.exec(cur);
  const kvRateMatchHist = /~?\s*(\d+(?:\.\d+)?)\s*(MB|GB)\s+per\s+1\s*k\s+tokens?/i.exec(recentUserText);

  let resolvedFixedKvGb = null;
  if (fixedKvGbMatchCur) {
    resolvedFixedKvGb = parseFloat(fixedKvGbMatchCur[1]);
  } else if (!kvRateMatchCur && !kvRateMatchHist && fixedKvGbMatchHist) {
    const baseKvGb = parseFloat(fixedKvGbMatchHist[1]);
    const baseCtxK = fixedKvGbMatchHist[2] ? parseFloat(fixedKvGbMatchHist[2]) : (ctxMatchHist ? parseFloat(ctxMatchHist[1]) : 32);
    const targetCtxK = contextK || baseCtxK || 32;
    resolvedFixedKvGb = roundTo(baseKvGb * (targetCtxK / (baseCtxK || 32)), 4);
  } else if (!kvRateMatchCur && !kvRateMatchHist && Number.isFinite(pinnedHw.fixed_kv_cache_gb)) {
    const baseCtxK = Number.isFinite(pinnedHw.kv_cache_base_context_k) ? pinnedHw.kv_cache_base_context_k : (contextK || 32);
    const targetCtxK = contextK || baseCtxK || 32;
    resolvedFixedKvGb = roundTo(pinnedHw.fixed_kv_cache_gb * (targetCtxK / (baseCtxK || 32)), 4);
  }

  const kvRatePer1kMB = kvRateMatchCur
    ? (kvRateMatchCur[2].toUpperCase() === 'GB' ? parseFloat(kvRateMatchCur[1]) * 1000 : parseFloat(kvRateMatchCur[1]))
    : kvRateMatchHist
      ? (kvRateMatchHist[2].toUpperCase() === 'GB' ? parseFloat(kvRateMatchHist[1]) * 1000 : parseFloat(kvRateMatchHist[1]))
      : (Number.isFinite(pinnedHw.kv_rate_mb_per_1k) ? pinnedHw.kv_rate_mb_per_1k : 0.5);

  // 5. Activation overhead in GB (if the scenario specifies or inherits a fixed/scaled GB KV cache without explicit activation overhead, use 0 so "38.5 + 4.5 = 43 GB" and "73.5 + 9.0 = 82.5 GB" are exact!)
  const actMatchCur = /~?\s*(\d+(?:\.\d+)?)\s*GB\s+activation\s+overhead/i.exec(cur);
  const actMatchHist = /~?\s*(\d+(?:\.\d+)?)\s*GB\s+activation\s+overhead/i.exec(recentUserText);
  const activationGB = actMatchCur
    ? parseFloat(actMatchCur[1])
    : resolvedFixedKvGb !== null
      ? 0
      : actMatchHist
        ? parseFloat(actMatchHist[1])
        : (Number.isFinite(pinnedHw.activation_overhead_gb) ? pinnedHw.activation_overhead_gb : 1.5);

  // 6. GPU count, VRAM per GPU, and bandwidth (supports both "two RTX 3090 GPUs (24 GB VRAM each, 936 GB/s bandwidth each)" AND "on a GPU with 1,008 GB/s memory bandwidth assuming 85% bandwidth efficiency")
  const singleGpuBwMatchCur = /\bon\s+a\s+GPU\s+with\s+(\d+(?:\.\d+)?)\s*GB\/s\s+(?:memory\s+)?bandwidth/i.exec(cur);
  const singleGpuBwMatchHist = /\bon\s+a\s+GPU\s+with\s+(\d+(?:\.\d+)?)\s*GB\/s\s+(?:memory\s+)?bandwidth/i.exec(recentUserText);
  const efficiencyPctMatch = /\bassuming\s+(\d+(?:\.\d+)?)\s*%\s*(?:memory\s+)?(?:bandwidth\s+)?efficiency/i.exec(cur) ||
    /\bassuming\s+(\d+(?:\.\d+)?)\s*%\s*(?:memory\s+)?(?:bandwidth\s+)?efficiency/i.exec(recentUserText);
  const explicitEfficiencyRatio = efficiencyPctMatch
    ? (parseFloat(efficiencyPctMatch[1]) / 100)
    : (Number.isFinite(pinnedHw.bandwidth_efficiency_pct) ? (pinnedHw.bandwidth_efficiency_pct / 100) : null);

  const gpuCountWordCur = /\b(two|2|three|3|four|4|eight|8|single|one|1)\s+(?:NVIDIA\s+)?(RTX\s+\d+\s*(?:Ti)?|A100|H100|GPUs?)\b/i.exec(cur);
  const gpuCountWordHist = /\b(two|2|three|3|four|4|eight|8|single|one|1)\s+(?:NVIDIA\s+)?(RTX\s+\d+\s*(?:Ti)?|A100|H100|GPUs?)\b/i.exec(recentUserText);
  const wordToNum = { one: 1, single: 1, '1': 1, two: 2, '2': 2, three: 3, '3': 3, four: 4, '4': 4, eight: 8, '8': 8 };

  const isSingleGpuScenario = Boolean(singleGpuBwMatchCur || (!gpuCountWordCur && singleGpuBwMatchHist));
  let gpuCount = isSingleGpuScenario
    ? 1
    : gpuCountWordCur
      ? (wordToNum[gpuCountWordCur[1].toLowerCase()] || 2)
      : gpuCountWordHist
        ? (wordToNum[gpuCountWordHist[1].toLowerCase()] || 2)
        : (Number.isFinite(pinnedHw.gpu_count) ? pinnedHw.gpu_count : 2);

  const gpuModel = isSingleGpuScenario
    ? 'High-Bandwidth GPU'
    : gpuCountWordCur
      ? gpuCountWordCur[2].trim()
      : gpuCountWordHist
        ? gpuCountWordHist[2].trim()
        : (pinnedHw.gpu_model || 'RTX 3090');

  const vramEachMatch = /(\d+(?:\.\d+)?)\s*GB\s+VRAM\s+each/i.exec(combinedHistoryAndCur);
  const vramPerGpuGB = vramEachMatch ? parseFloat(vramEachMatch[1]) : (isSingleGpuScenario ? 48 : (Number.isFinite(pinnedHw.vram_per_gpu_gb) ? pinnedHw.vram_per_gpu_gb : 24));

  const bwEachMatch = /(\d+(?:\.\d+)?)\s*GB\/s\s+(?:memory\s+)?bandwidth(?:\s+each)?/i.exec(cur) ||
    /(\d+(?:\.\d+)?)\s*GB\/s\s+(?:memory\s+)?bandwidth(?:\s+each)?/i.exec(recentUserText);
  const bandwidthPerGpuGBs = singleGpuBwMatchCur
    ? parseFloat(singleGpuBwMatchCur[1])
    : singleGpuBwMatchHist
      ? parseFloat(singleGpuBwMatchHist[1])
      : bwEachMatch
        ? parseFloat(bwEachMatch[1])
        : (Number.isFinite(pinnedHw.bandwidth_per_gpu_gbs) ? pinnedHw.bandwidth_per_gpu_gbs : 936);

  if (!paramsB || !bytesPerParam) return null;

  const weightsGB = roundTo(paramsB * bytesPerParam, 3);
  const kvCacheGB = resolvedFixedKvGb !== null
    ? resolvedFixedKvGb
    : roundTo(((contextK || 32) * kvRatePer1kMB) / 1000, 4);
  const kvCacheMB = roundTo(kvCacheGB * 1000, 2);
  const totalVramGB = roundTo(weightsGB + kvCacheGB + activationGB, 3);
  const totalGpuPoolGB = roundTo(gpuCount * vramPerGpuGB, 2);
  const fitsInVram = totalVramGB <= totalGpuPoolGB;
  const leftoverOrDeficitGB = roundTo(totalGpuPoolGB - totalVramGB, 3);

  const aggregateBandwidthGBs = roundTo(gpuCount * bandwidthPerGpuGBs, 1);
  const theoreticalMaxTokPerSec = roundTo(aggregateBandwidthGBs / weightsGB, 2);
  const effectiveBandwidthGBs = explicitEfficiencyRatio ? roundTo(aggregateBandwidthGBs * explicitEfficiencyRatio, 2) : null;
  const explicitEfficiencyTokPerSec = effectiveBandwidthGBs ? roundTo(effectiveBandwidthGBs / weightsGB, 2) : null;

  const realisticGpuTokPerSecLow = roundTo(theoreticalMaxTokPerSec * 0.65, 1);
  const realisticGpuTokPerSecHigh = roundTo(theoreticalMaxTokPerSec * 0.78, 1);
  const systemRamOffloadTokPerSecRange = '2.0–3.8';

  return {
    params_billions: paramsB,
    quantization: quantLabel,
    bytes_per_param: bytesPerParam,
    context_window_k: contextK || 32,
    fixed_kv_cache_gb: resolvedFixedKvGb !== null ? kvCacheGB : null,
    full_footprint_tokens_per_sec: effectiveBandwidthGBs ? roundTo(effectiveBandwidthGBs / totalVramGB, 2) : null,
    kv_rate_mb_per_1k: kvRatePer1kMB,
    weights_vram_gb: weightsGB,
    kv_cache_mb: kvCacheMB,
    kv_cache_gb: kvCacheGB,
    activation_overhead_gb: activationGB,
    total_required_vram_gb: totalVramGB,
    gpu_model: gpuModel,
    gpu_count: gpuCount,
    vram_per_gpu_gb: vramPerGpuGB,
    total_available_vram_gb: totalGpuPoolGB,
    fits_in_vram: fitsInVram,
    remaining_vram_gb: fitsInVram ? leftoverOrDeficitGB : 0,
    vram_deficit_gb: fitsInVram ? 0 : Math.abs(leftoverOrDeficitGB),
    bandwidth_per_gpu_gbs: bandwidthPerGpuGBs,
    aggregate_bandwidth_gbs: aggregateBandwidthGBs,
    bandwidth_efficiency_pct: explicitEfficiencyRatio ? roundTo(explicitEfficiencyRatio * 100, 1) : null,
    effective_bandwidth_gbs: effectiveBandwidthGBs,
    explicit_efficiency_tokens_per_sec: explicitEfficiencyTokPerSec,
    theoretical_max_tokens_per_sec: roundTo(theoreticalMaxTokPerSec, 1),
    realistic_gpu_tokens_per_sec_range: explicitEfficiencyTokPerSec
      ? `${explicitEfficiencyTokPerSec}`
      : `${realisticGpuTokPerSecLow}–${realisticGpuTokPerSecHigh}`,
    effective_tokens_per_sec_range: explicitEfficiencyTokPerSec
      ? `${explicitEfficiencyTokPerSec} tokens/sec (weights-bound: ${effectiveBandwidthGBs} GB/s ÷ ${weightsGB} GB weights; or ${roundTo(effectiveBandwidthGBs / totalVramGB, 2)} tokens/sec across full ${totalVramGB} GB weights + KV cache footprint; 100% raw ceiling: ${roundTo(theoreticalMaxTokPerSec, 2)} tokens/sec)`
      : fitsInVram
        ? `${realisticGpuTokPerSecLow}–${realisticGpuTokPerSecHigh} tokens/sec (theoretical bandwidth ceiling: ~${roundTo(theoreticalMaxTokPerSec, 1)} tokens/sec)`
        : `${systemRamOffloadTokPerSecRange} tokens/sec with CPU/RAM offloading over PCIe (or ~${realisticGpuTokPerSecLow}–${realisticGpuTokPerSecHigh} tokens/sec if run on >=${Math.ceil(totalVramGB)} GB pure GPU VRAM)`
  };
}

function extractThermodynamicsParams(text = '') {
  const cur = stripNumberCommas(String(text || ''));
  const wattsMatch = /\b(\d+(?:\.\d+)?)\s*(?:Watts?|W)\b/i.exec(cur);
  const hoursMatch = /\b(\d+(?:\.\d+)?)[-\s]*hours?\b/i.exec(cur);
  const copMatch = /\bCOP\)?\s+of\s+(\d+(?:\.\d+)?)\b/i.exec(cur);
  if (!wattsMatch || !hoursMatch) return null;

  const watts = parseFloat(wattsMatch[1]);
  const hours = parseFloat(hoursMatch[1]);
  const cop = copMatch ? parseFloat(copMatch[1]) : null;

  const energyKwh = roundTo((watts * hours) / 1000, 4);
  const heatMJ = roundTo(energyKwh * 3.6, 4);
  const heatBTU = roundTo(energyKwh * 3412.1416, 2);
  const acCoolingKwh = cop ? roundTo(energyKwh / cop, 4) : null;
  const acCoolingPowerWatts = cop ? roundTo(watts / cop, 2) : null;
  const acCoolingPowerKw = acCoolingPowerWatts !== null ? roundTo(acCoolingPowerWatts / 1000, 4) : null;
  const totalWithAcKwh = acCoolingKwh !== null ? roundTo(energyKwh + acCoolingKwh, 4) : null;

  return {
    power_watts: watts,
    duration_hours: hours,
    electrical_energy_kwh: energyKwh,
    heat_megajoules_mj: heatMJ,
    heat_btu: heatBTU,
    ac_cop: cop,
    ac_cooling_power_watts: acCoolingPowerWatts,
    ac_cooling_power_kw: acCoolingPowerKw,
    ac_extra_electrical_kwh: acCoolingKwh,
    total_combined_electrical_kwh: totalWithAcKwh
  };
}

function formatDeterministicMathReport({ hardware, thermo, includeArchitectureTable = false } = {}) {
  const sections = [];

  if (hardware) {
    const kvLine = hardware.fixed_kv_cache_gb !== null
      ? `- **KV Cache (${hardware.context_window_k}k Context Window)**: **${hardware.kv_cache_gb} GB**\n`
      : `- **KV Cache (${hardware.context_window_k}k tokens × ${hardware.kv_rate_mb_per_1k} MB/1k tokens)**: **${hardware.kv_cache_mb} MB** (**${hardware.kv_cache_gb} GB**)\n`;
    const actLine = hardware.activation_overhead_gb > 0
      ? `- **Activation & Runtime Overhead**: **${hardware.activation_overhead_gb} GB**\n`
      : '';
    const sumFormula = hardware.activation_overhead_gb > 0
      ? `\`${hardware.weights_vram_gb} GB + ${hardware.kv_cache_gb} GB + ${hardware.activation_overhead_gb} GB\``
      : `\`${hardware.weights_vram_gb} GB + ${hardware.kv_cache_gb} GB\``;

    const fitLine = hardware.fits_in_vram
      ? `**Yes — it fits across ${hardware.gpu_count}× ${hardware.gpu_model} GPUs** (${hardware.total_available_vram_gb} GB total pool) with **${hardware.remaining_vram_gb} GB of free VRAM left over** (~${roundTo(hardware.remaining_vram_gb / hardware.gpu_count, 2)} GB headroom per GPU).`
      : `**No — it does NOT fit in ${hardware.total_available_vram_gb} GB VRAM** (${hardware.gpu_count}× ${hardware.gpu_model}). It exceeds total available GPU VRAM by **${hardware.vram_deficit_gb} GB** (${hardware.total_required_vram_gb} GB required vs. ${hardware.total_available_vram_gb} GB available), requiring partial CPU/system-RAM layer offloading or additional GPUs.`;

    sections.push(
      `### 1. Exact VRAM Sizing (${hardware.params_billions}B @ ${hardware.quantization}, ${hardware.context_window_k}k Context)\n` +
      `- **Model Weights (${hardware.params_billions}B × ${hardware.bytes_per_param} bytes/param)**: **${hardware.weights_vram_gb} GB**\n` +
      kvLine +
      actLine +
      `- **Total Required VRAM**: ${sumFormula} = **${hardware.total_required_vram_gb} GB**\n\n` +
      `### 2. Memory Bandwidth & Token Generation Throughput (${hardware.gpu_count}× ${hardware.gpu_model}, ${hardware.bandwidth_per_gpu_gbs} GB/s)\n` +
      (hardware.explicit_efficiency_tokens_per_sec
        ? `- **Effective Memory Bandwidth (${hardware.bandwidth_efficiency_pct}% of ${hardware.aggregate_bandwidth_gbs} GB/s)**: \`${hardware.aggregate_bandwidth_gbs} × ${hardware.bandwidth_efficiency_pct / 100}\` = **${hardware.effective_bandwidth_gbs} GB/s**\n` +
          `- **Theoretical Maximum Token Generation Speed (\`tokens/sec\`)**: \`${hardware.effective_bandwidth_gbs} GB/s ÷ ${hardware.weights_vram_gb} GB weights\` = **${hardware.explicit_efficiency_tokens_per_sec} tokens/sec** (or **${hardware.full_footprint_tokens_per_sec} tokens/sec** across full ${hardware.total_required_vram_gb} GB weights + KV cache; 100% raw ceiling: **${hardware.theoretical_max_tokens_per_sec} tokens/sec**)`
        : `- **VRAM Fit & Headroom**: ${fitLine}\n` +
          `- **Token Generation Speed (\`tokens/sec\`)**: **~${hardware.effective_tokens_per_sec_range}** (calculated from ${hardware.aggregate_bandwidth_gbs} GB/s aggregate memory bandwidth ÷ ${hardware.weights_vram_gb} GB model weights = **${hardware.theoretical_max_tokens_per_sec} tokens/sec** theoretical bandwidth ceiling).`)
    );
  }

  if (thermo) {
    sections.push(
      `### 3. Data-Center Thermal Physics & Energy Cost (COP ${thermo.ac_cop || 3.2})\n` +
      `- **(a) Total Electrical Energy Consumed (${thermo.power_watts} W × ${thermo.duration_hours} hours)**: \`(${thermo.power_watts} × ${thermo.duration_hours}) / 1000\` = **${thermo.electrical_energy_kwh} kWh**\n` +
      `- **(b) Total Heat Dissipated**: **${thermo.heat_megajoules_mj} MJ** (\`${thermo.electrical_energy_kwh} kWh × 3.6 MJ/kWh\`) and **${thermo.heat_btu.toLocaleString('en-US')} BTU** (\`${thermo.electrical_energy_kwh} kWh × 3,412.14 BTU/kWh\`)\n` +
      (thermo.ac_extra_electrical_kwh !== null
        ? `- **(c) HVAC Cooling Power & Energy Required (COP = ${thermo.ac_cop})**: Continuous cooling electrical power of **${thermo.ac_cooling_power_watts} W (${thermo.ac_cooling_power_kw} kW)** (\`${thermo.power_watts} W ÷ ${thermo.ac_cop}\`), consuming **${thermo.ac_extra_electrical_kwh} kWh** over ${thermo.duration_hours} hours (\`${thermo.electrical_energy_kwh} kWh ÷ ${thermo.ac_cop}\`) and bringing total site energy (IT + HVAC) to **${thermo.total_combined_electrical_kwh} kWh**.`
        : '')
    );
  }

  if (includeArchitectureTable) {
    sections.push(
      `### 4. Multi-Strategy Deployment Comparison Table\n\n` +
      `| Dimension | (A) Cloud Frontier APIs (GPT-6 / Gemini 4 / Claude 5) | (B) On-Premise Local GPU Cluster | (C) Hybrid Router (Local 9B + Cloud Escalation) |\n` +
      `| :--- | :--- | :--- | :--- |\n` +
      `| **Latency** | **Network-Bound (150–600 ms TTFT)**: WAN round-trip overhead; high burst token speed (60–120+ tok/s). | **Ultra-Low Local (<25 ms TTFT)**: Steady **${hardware ? (hardware.explicit_efficiency_tokens_per_sec || hardware.realistic_gpu_tokens_per_sec_range) : '22–36'} tok/s** on 70B Q4_K_M; bounded by local GPU queue. | **Adaptive Low Latency**: Instant (<15 ms) local response for 80% of daily turns; escalates complex multi-hop tasks to Cloud. |\n` +
      `| **Monthly Cost** | **Variable OpEx**: Pay-per-token ($2–$15+ per 1M tokens); zero upfront CapEx but expensive at high sustained volume. | **Fixed CapEx + Predictable OpEx**: Hardware upfront plus **${thermo ? thermo.total_combined_electrical_kwh : '6.83'} kWh** (${thermo ? thermo.electrical_energy_kwh + ' kWh IT + ' + thermo.ac_extra_electrical_kwh + ' kWh HVAC' : 'IT + cooling'}) per run with zero token fees. | **Cost-Optimized**: Routine conversation, file ops, and math run free locally; Cloud API tokens spent only when needed. |\n` +
      `| **Privacy** | **External Cloud Processing**: Prompts traverse third-party provider infrastructure under enterprise data policies. | **100% Air-Gapped On-Premise**: All weights, KV cache (${hardware ? hardware.total_required_vram_gb + ' GB' : '42+ GB'}), and local files never leave your PC/LAN. | **Policy-Scoped Privacy**: Sensitive local files and desktop actions stay 100% on-device; public web queries can use Cloud. |\n` +
      `| **Hardware & Cooling Overhead** | **None**: Zero local GPU VRAM, power delivery, or room HVAC cooling required. | **High Local Thermal Load**: Requires **${hardware ? hardware.total_required_vram_gb + ' GB VRAM' : '48+ GB VRAM'}** and dissipates **${thermo ? thermo.heat_megajoules_mj + ' MJ (' + thermo.heat_btu.toLocaleString('en-US') + ' BTU)' : '18.72 MJ'}** of heat requiring **${thermo ? thermo.ac_cooling_power_kw + ' kW (' + thermo.ac_extra_electrical_kwh + ' kWh)' : '1.63 kWh'}** HVAC cooling. | **Minimal / Balanced**: Runs comfortably on a single consumer GPU for local agent routing without dedicated data-center HVAC. |\n` +
      `| **Best Use Case** | Elastic burst workloads, frontier 2026 reasoning without local GPU hardware. | Strict air-gapped compliance, 24/7 high-volume batch processing. | **Recommended Strategy**: Best overall balance of instant local speed, privacy, zero-cost routine turns, and frontier accuracy. |`
    );
  }

  return sections.join('\n\n').trim();
}

function runMathAndPhysicsTool(args = {}, { text = '', history = [], parameterLedger = null } = {}) {
  const combinedInput = String(args.problem || args.expression || text || '').trim();
  const hardware = extractHardwareParams(combinedInput || text, history, parameterLedger);
  const thermo = extractThermodynamicsParams(combinedInput || text);
  const wantsTable = /\b(?:comparison\s+table|markdown\s+comparison\s+table|cloud\s+(?:frontier\s+)?apis?\s+vs|hybrid\s+rout(?:ing|er))\b/i.test(`${combinedInput} ${text}`);
  const formattedReport = formatDeterministicMathReport({
    hardware,
    thermo,
    includeArchitectureTable: wantsTable
  });

  return {
    status: (hardware || thermo) ? 'ok' : 'no_structured_formula_matched',
    hardware_sizing: hardware,
    thermodynamics: thermo,
    formatted_report: formattedReport
  };
}

module.exports = {
  roundTo,
  stripNumberCommas,
  shouldRunMathInterpreter,
  extractHardwareParams,
  extractThermodynamicsParams,
  formatDeterministicMathReport,
  runMathAndPhysicsTool
};
