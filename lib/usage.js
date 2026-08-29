/**
 * Rough remaining-time estimates from provider quotas + local burn rate.
 *
 * ElevenLabs platform credits: Speech-to-Text ≈ 330 credits / audio minute.
 * OpenAI/Claude: regular API keys cannot read remaining balance, so we use
 * optional user budgets + session burn, plus dashboard links.
 */

export const ELEVENLABS_STT_CREDITS_PER_MIN = 330;

// Rough USD burn assumptions for subtitle workloads (very approximate).
export const OPENAI_WHISPER_USD_PER_MIN = 0.006;
export const OPENAI_GPT_TRANSLATE_USD_PER_MIN = 0.008; // gpt-4o-mini-ish subtitle traffic
export const CLAUDE_TRANSLATE_USD_PER_MIN = 0.01; // Haiku-ish subtitle traffic

export async function fetchElevenLabsSubscription(apiKey) {
  const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
    headers: { "xi-api-key": apiKey }
  });
  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`ElevenLabs quota check failed (${res.status}): ${detail}`);
  }
  return res.json();
}

export function estimateFromElevenLabs(subscription, session = {}) {
  const used = Number(subscription.character_count) || 0;
  const limit = Number(subscription.character_limit) || 0;
  if (!limit) {
    return {
      provider: "elevenlabs",
      label: "ElevenLabs credits unavailable",
      remainingMinutes: null,
      detail: "Could not read credit limit from your ElevenLabs account."
    };
  }

  const remainingCredits = Math.max(0, limit - used);
  const remainingMinutes = remainingCredits / ELEVENLABS_STT_CREDITS_PER_MIN;

  // If this session already burned audio, note it
  const sessionMin = (Number(session.audioMsProcessed) || 0) / 60000;

  return {
    provider: "elevenlabs",
    label: formatMinutesRange(remainingMinutes * 0.85, remainingMinutes * 1.1),
    remainingMinutes,
    remainingCredits,
    creditLimit: limit,
    creditsUsed: used,
    tier: subscription.tier || null,
    detail: `${Math.round(remainingCredits).toLocaleString()} credits left (~${ELEVENLABS_STT_CREDITS_PER_MIN}/audio min)${
      sessionMin > 0.05 ? ` · ${sessionMin.toFixed(1)} min used this session` : ""
    }`
  };
}

export function estimateFromBudgets(settings, session = {}) {
  const audioMin = (Number(session.audioMsProcessed) || 0) / 60000;
  const parts = [];

  if (settings.provider === "openai_only" && settings.openaiBudgetUsd > 0) {
    const combined = OPENAI_WHISPER_USD_PER_MIN + OPENAI_GPT_TRANSLATE_USD_PER_MIN;
    const left = settings.openaiBudgetUsd / combined;
    parts.push({
      name: "OpenAI (Whisper + GPT)",
      minutes: left,
      detail: `Budget $${Number(settings.openaiBudgetUsd).toFixed(2)} ≈ $${combined.toFixed(3)}/stream min`
    });
  } else if (settings.provider === "openai_claude" && settings.openaiBudgetUsd > 0) {
    const whisperLeft = settings.openaiBudgetUsd / OPENAI_WHISPER_USD_PER_MIN;
    parts.push({
      name: "OpenAI Whisper",
      minutes: whisperLeft,
      detail: `Budget $${Number(settings.openaiBudgetUsd).toFixed(2)} ≈ $${OPENAI_WHISPER_USD_PER_MIN}/audio min`
    });
  }

  if (
    (settings.provider === "elevenlabs_claude" || settings.provider === "openai_claude") &&
    settings.claudeBudgetUsd > 0
  ) {
    const claudeLeft = settings.claudeBudgetUsd / CLAUDE_TRANSLATE_USD_PER_MIN;
    parts.push({
      name: "Claude",
      minutes: claudeLeft,
      detail: `Budget $${Number(settings.claudeBudgetUsd).toFixed(2)} ≈ $${CLAUDE_TRANSLATE_USD_PER_MIN}/stream min`
    });
  }

  if (!parts.length) {
    return {
      provider: "budget",
      label: "Set a budget for estimates",
      remainingMinutes: null,
      detail:
        "OpenAI/Claude keys cannot report remaining balance to this extension. Add an optional monthly budget in Settings, or check the usage dashboards."
    };
  }

  const bottleneck = parts.reduce((a, b) => (a.minutes < b.minutes ? a : b));
  return {
    provider: "budget",
    label: formatMinutesRange(bottleneck.minutes * 0.8, bottleneck.minutes * 1.15),
    remainingMinutes: bottleneck.minutes,
    bottleneck: bottleneck.name,
    parts,
    detail: `Limited by ${bottleneck.name}. ${parts.map((p) => p.detail).join(" · ")}${
      audioMin > 0.05 ? ` · ${audioMin.toFixed(1)} min this session` : ""
    }`
  };
}

export async function buildUsageEstimate(settings, session = {}) {
  if (settings.provider === "elevenlabs_claude" && settings.elevenlabsApiKey) {
    try {
      const sub = await fetchElevenLabsSubscription(settings.elevenlabsApiKey);
      const eleven = estimateFromElevenLabs(sub, session);

      // Also consider Claude budget if set — take the lower remaining time
      if (settings.claudeBudgetUsd > 0) {
        const claudeMinutes = settings.claudeBudgetUsd / CLAUDE_TRANSLATE_USD_PER_MIN;
        if (eleven.remainingMinutes != null && claudeMinutes < eleven.remainingMinutes) {
          return {
            ...eleven,
            label: formatMinutesRange(claudeMinutes * 0.8, claudeMinutes * 1.15),
            remainingMinutes: claudeMinutes,
            bottleneck: "Claude",
            detail: `Limited by Claude budget ($${Number(settings.claudeBudgetUsd).toFixed(2)}). ElevenLabs still has ~${Math.round(
              eleven.remainingMinutes
            )} audio min.`
          };
        }
      }
      return eleven;
    } catch (err) {
      return {
        provider: "elevenlabs",
        label: "Quota check failed",
        remainingMinutes: null,
        detail: err.message || String(err)
      };
    }
  }

  return estimateFromBudgets(settings, session);
}

export function formatMinutesRange(low, high) {
  const a = Math.max(0, low);
  const b = Math.max(a, high);
  if (b < 1) return "< 1 min left (rough)";
  if (b < 90) return `~${Math.round(a)}–${Math.round(b)} min left (rough)`;
  const ah = a / 60;
  const bh = b / 60;
  if (bh < 48) return `~${ah.toFixed(1)}–${bh.toFixed(1)} hr left (rough)`;
  return `~${Math.round(ah / 24)}–${Math.round(bh / 24)} days left (rough)`;
}

async function safeText(res) {
  try {
    const j = await res.json();
    return j.detail?.message || j.detail || j.error?.message || JSON.stringify(j);
  } catch {
    try {
      return await res.text();
    } catch {
      return res.statusText || "unknown error";
    }
  }
}
