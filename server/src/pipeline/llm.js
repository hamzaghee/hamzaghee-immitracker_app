/**
 * Calls to the model that writes and fact-checks the analysis.
 *
 * Two providers, chosen with LLM_PROVIDER:
 *
 *   google  (default)  Google's Generative Language API (Gemini), with a key.
 *   openai             Any OpenAI-compatible chat completions server, such as
 *                      a model running locally under llama.cpp, LM Studio,
 *                      Ollama or vLLM. Set LLM_API_BASE to its /v1 address.
 *
 * Shared by the two model calls in a report — the writer and the separate fact
 * check — so both get the same fallback chain, timeouts and error handling.
 *
 * The Google key travels in the x-goog-api-key header rather than the query
 * string, so it cannot end up in request logs, proxy access logs or browser
 * history, and no key is ever returned to the client.
 */

const PROVIDER = process.env.LLM_PROVIDER === 'openai' ? 'openai' : 'google';
const IS_GOOGLE = PROVIDER === 'google';

const API_BASE = (
  process.env.LLM_API_BASE || (IS_GOOGLE ? 'https://generativelanguage.googleapis.com/v1beta' : '')
).replace(/\/+$/, '');
const API_KEY = IS_GOOGLE
  ? process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || ''
  : process.env.LLM_API_KEY || '';

/**
 * Reasoning models (Qwen3 and similar) think at length before answering. Off
 * by default: on a local GPU it multiplies the time a report takes, and the
 * fact check reviews the output either way. LLM_THINKING=1 turns it back on.
 * Sent as a chat-template argument, which servers that do not know it ignore.
 */
const THINKING = process.env.LLM_THINKING === '1';

/**
 * The API lists models as "models/<id>", and the URL this builds already
 * includes that segment — so strip the prefix rather than producing
 * ".../models/models%2F<id>", which 404s. Copying an id straight from the
 * models listing is the obvious thing to do, so it should just work.
 */
const normaliseModel = (m) => String(m || '').replace(/^models\//, '').trim();

/**
 * Measured on this API against the real report prompt and schema, 7 runs each
 * (October 2026):
 *
 *   gemini-flash-lite-latest  7/7, ~4s                     <- default
 *   gemini-3.5-flash-lite     6/7, ~4s                     <- fallback 1
 *   gemini-3.1-flash-lite     4/7, ~2s, otherwise 503      <- fallback 2
 *   gemini-3.7-flash          2/7, ~110s, otherwise 503    <- fallback 3
 *   gemma-4-31b-it            0/7, 500 / 503 throughout (but see below)
 *   gemini-flash-latest       1/7, 503 or timeout
 *   gemini-2.5-*              404, no longer available to new keys
 *   gemini-pro-latest         429, no free-tier quota
 *
 * Gemma has since recovered: in November 2026 the Railway deployments, which
 * run gemma-4-31b-it first, wrote a Spousal report with it, and the fact check
 * fell back to gemini-3.5-flash-lite. One run, not a re-measurement.
 *
 * Override with LLM_MODEL; a "models/" prefix is accepted. With the openai
 * provider it is the name sent to the server and shown on the report; a
 * single-model server such as llama.cpp ignores it.
 */
export const LLM_MODEL =
  normaliseModel(process.env.LLM_MODEL) || (IS_GOOGLE ? 'gemini-flash-lite-latest' : 'local-model');

/**
 * Models tried in order when the one before is overloaded. Override with a
 * comma-separated LLM_FALLBACK_MODELS; set it empty to disable fallback. The
 * primary is never repeated, and at most three fallbacks are used. The
 * default chain is Gemini models, so the openai provider has none by default.
 */
const MAX_FALLBACKS = 3;
export const FALLBACK_MODELS = [
  ...new Set(
    (process.env.LLM_FALLBACK_MODELS ??
      (IS_GOOGLE ? 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.7-flash' : ''))
      .split(',')
      .map(normaliseModel)
      .filter((m) => m && m !== LLM_MODEL)
  ),
].slice(0, MAX_FALLBACKS);
const MODEL_CHAIN = [LLM_MODEL, ...FALLBACK_MODELS];

/**
 * Failures worth moving to the next model on, and the ones that are not.
 *
 * Moved on from: an overloaded model (these statuses, a timeout, a dropped
 * connection), and a model that answered but unusably: text that is not JSON,
 * a reply cut short or blocked (finish reason other than STOP), or an empty
 * one. Those are about one model's answer, and the next model may well give a
 * good one.
 *
 * Not moved on from: a bad key (400/403) or retired model (404). Those fail the
 * same way everywhere, so they return at once rather than hiding a
 * configuration error behind the fallbacks.
 */
const OVERLOAD_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * Per-attempt limit. Healthy responses arrive in seconds; an overloaded model
 * tends to hang until the timeout, so a full two minutes per attempt across
 * four models would stall the report for eight. A local model on one GPU is
 * slower but does not hang, so raise this with LLM_ATTEMPT_TIMEOUT_MS.
 */
export const ATTEMPT_TIMEOUT_MS = Number(process.env.LLM_ATTEMPT_TIMEOUT_MS) || 60000;

/**
 * Send `responseSchema` alongside the JSON mime type.
 *
 * Measured against this API: Gemma **requires** the schema. With the mime type
 * alone it returns its reasoning as prose rather than JSON, and the parse
 * fails. LLM_USE_SCHEMA=0 remains as an escape hatch for a model that rejects
 * the schema outright, but it should not be needed for Gemma or Gemini.
 */
const USE_SCHEMA = process.env.LLM_USE_SCHEMA !== '0';

/** Google needs a key; a local server needs only its address. */
export const llmConfigured = () => (IS_GOOGLE ? Boolean(API_KEY) : Boolean(API_BASE));

const notConfiguredReason = () => (IS_GOOGLE ? 'GOOGLE_API_KEY is not set' : 'LLM_API_BASE is not set');

/**
 * Whether generated prose is configured. Reports configuration only — it does
 * not call the API, so it stays cheap enough for the health endpoint. Neither
 * the key nor the server address is included in the result.
 */
export function probeLlm() {
  const available = llmConfigured();
  return {
    available,
    provider: IS_GOOGLE ? 'google-generative-language' : 'openai-compatible',
    model: LLM_MODEL,
    fallbackModels: FALLBACK_MODELS,
    reason: available ? undefined : notConfiguredReason(),
  };
}

/**
 * A model told to emit JSON often wraps it in a fenced block anyway. Strip that
 * before parsing rather than failing the whole report over punctuation.
 */
export function parseJsonLoosely(text) {
  const trimmed = String(text || '').trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    // Last resort: the outermost object in the response.
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(unfenced.slice(start, end + 1));
    throw new Error('response was not JSON');
  }
}

/** An error response's own message, which tells a bad key from a bad model name from a quota trip. */
async function errorDetail(res) {
  try {
    const body = await res.json();
    const e = body?.error;
    return (typeof e === 'string' ? e : e?.message) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** A thrown fetch, as a failed attempt. A timeout or dropped connection counts as overloaded. */
function fetchFailure(model, err) {
  const overloaded = err.name === 'TimeoutError' || err.name === 'TypeError';
  const reason = err.name === 'TimeoutError' ? 'no response before the timeout' : err.message;
  return { ok: false, overloaded, reason: `${model}: ${reason}` };
}

/**
 * Gemini's schema dialect adds `propertyOrdering`, which is not JSON Schema.
 * Removed for OpenAI-compatible servers; their grammar follows the order of
 * `properties`, which the schemas here already list in the order wanted.
 */
function toJsonSchema(value) {
  if (Array.isArray(value)) return value.map(toJsonSchema);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (k !== 'propertyOrdering') out[k] = toJsonSchema(v);
  return out;
}

/** One chat completions call to an OpenAI-compatible server. Never throws. */
async function callOpenAiCompatible(model, prompt, schema, timeoutMs) {
  try {
    const res = await fetch(`${API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        response_format:
          USE_SCHEMA && schema
            ? { type: 'json_schema', json_schema: { name: 'response', strict: true, schema: toJsonSchema(schema) } }
            : { type: 'json_object' },
        chat_template_kwargs: { enable_thinking: THINKING },
      }),
    });
    if (!res.ok) {
      return { ok: false, overloaded: OVERLOAD_STATUSES.has(res.status), reason: `${model}: ${await errorDetail(res)}` };
    }

    const choice = (await res.json())?.choices?.[0];
    const finish = choice?.finish_reason;
    if (!choice || (finish && finish !== 'stop')) {
      return { ok: false, unusable: true, reason: `${model} returned no usable output (finish_reason: ${finish || 'none'})` };
    }
    const text = choice.message?.content || '';
    if (!text.trim()) return { ok: false, unusable: true, reason: `${model} returned an empty response` };
    return { ok: true, text };
  } catch (err) {
    return fetchFailure(model, err);
  }
}

/**
 * One generateContent call. Never throws. `overloaded` and `unusable` mark
 * the failures that justify trying the next model.
 */
async function callModel(model, prompt, schema, timeoutMs) {
  if (!IS_GOOGLE) return callOpenAiCompatible(model, prompt, schema, timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Header rather than ?key= so the secret stays out of any URL log.
        'x-goog-api-key': API_KEY,
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          ...(USE_SCHEMA && schema ? { responseSchema: schema } : {}),
        },
      }),
    });

    if (!res.ok) {
      // The API's own message, never the key.
      return { ok: false, overloaded: OVERLOAD_STATUSES.has(res.status), reason: `${model}: ${await errorDetail(res)}` };
    }

    const body = await res.json();
    const candidate = body?.candidates?.[0];
    const finish = candidate?.finishReason;

    if (!candidate || (finish && finish !== 'STOP')) {
      return {
        ok: false,
        unusable: true,
        reason: `${model} returned no usable output (finishReason: ${finish || 'none'})`,
      };
    }

    const text = (candidate.content?.parts || []).map((p) => p.text || '').join('');
    if (!text.trim()) return { ok: false, unusable: true, reason: `${model} returned an empty response` };
    return { ok: true, text };
  } catch (err) {
    // A timeout is how an overloaded model usually fails; a dropped connection
    // ("fetch failed") is treated the same.
    return fetchFailure(model, err);
  }
}

/**
 * Runs a prompt down the model chain until one answers with parseable JSON.
 * Never throws.
 *
 * When a model is overloaded, or answers with something unusable, the next one
 * is tried, silently: the caller only learns which model answered.
 *
 * @param {object} args
 * @param {string} args.prompt
 * @param {object} args.schema responseSchema for the call
 * @param {number} args.deadline epoch ms after which no new attempt starts
 * @param {number} [args.timeoutMs] per-attempt cap
 * @returns {Promise<{ok:true, json:object, model:string} | {ok:false, reason:string}>}
 */
export async function generateJson({ prompt, schema, deadline, timeoutMs = ATTEMPT_TIMEOUT_MS }) {
  if (!llmConfigured()) return { ok: false, reason: notConfiguredReason() };

  let result;
  const tried = [];
  const outcomes = [];
  for (const [i, model] of MODEL_CHAIN.entries()) {
    const remaining = deadline - Date.now();
    if (remaining < 5000) {
      if (!result) result = { ok: false, reason: 'no time left for the model call' };
      break;
    }

    tried.push(model);
    result = await callModel(model, prompt, schema, Math.min(timeoutMs, remaining));
    if (result.ok) {
      try {
        return { ok: true, json: parseJsonLoosely(result.text), model };
      } catch (err) {
        // It answered, but not in JSON: another model may do better.
        result = { ok: false, unusable: true, reason: `${model}: ${err.message}` };
      }
    }
    if (!result.overloaded && !result.unusable) break;
    outcomes.push(result.overloaded ? 'busy' : 'unusable');

    const next = MODEL_CHAIN[i + 1];
    if (next) console.warn(`[llm] ${result.reason} — trying ${next}`);
  }

  const chainFailed = (result.overloaded || result.unusable) && tried.length > 1;
  const reason = !chainFailed
    ? result.reason
    : outcomes.every((o) => o === 'busy')
      ? `All ${tried.length} models were busy (${tried.join(', ')}). Last error: ${result.reason}`
      : `None of the ${tried.length} models gave a usable answer (${tried.join(', ')}). Last error: ${result.reason}`;
  return { ok: false, reason };
}
