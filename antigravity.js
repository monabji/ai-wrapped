// Antigravity keeps each chat in its own SQLite file, with the usage of every request inside
// protobuf messages. Only counts, ids, times and model names are taken from them.
const text = new TextDecoder();
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);

const reader = (bytes) => {
  let i = 0;
  return {
    more: () => i < bytes.length,
    varint() {
      let value = 0;
      for (let scale = 1; i < bytes.length; scale *= 128) {
        const byte = bytes[i++];
        value += (byte & 127) * scale;
        if (byte < 128) break;
      }
      return value;
    },
    take(size) {
      const part = bytes.subarray(i, i + size);
      i += size;
      return part;
    },
  };
};
// Reads the fields of one message, by number.
function decode(bytes) {
  const fields = [];
  const input = reader(bytes);
  while (input.more()) {
    const tag = input.varint();
    const field = Math.floor(tag / 8);
    if (tag % 8 === 0) fields.push([field, input.varint()]);
    else if (tag % 8 === 2) fields.push([field, input.take(input.varint())]);
    else if (tag % 8 === 1) input.take(8);
    else if (tag % 8 === 5) input.take(4);
    else break;
  }
  const all = (field, type) =>
    fields
      .filter(([f, v]) => f === field && typeof v === type)
      .map(([, v]) => v);
  return {
    number: (field) => count(all(field, "number").at(-1)),
    // Lists of numbers can be packed into one value.
    numbers: (field) => [
      ...all(field, "number"),
      ...all(field, "object").flatMap((packed) => {
        const input = reader(packed);
        const list = [];
        while (input.more()) list.push(input.varint());
        return list;
      }),
    ],
    messages: (field) => all(field, "object").map(decode),
    message: (field) => all(field, "object").slice(0, 1).map(decode)[0],
    string: (field) => text.decode(all(field, "object").at(-1)).trim(),
  };
}

const timestamp = (message) =>
  message ? message.number(1) * 1000 + Math.floor(message.number(2) / 1e6) : 0;

function readUsage(message) {
  if (!message) return null;
  const output = Math.max(
    message.number(3),
    message.number(9) + message.number(10), // reasoning and visible output
  );
  const tokens =
    message.number(2) + message.number(4) + message.number(5) + output;
  if (!tokens) return null;
  return {
    tokens,
    model: message.number(1),
    ids: [11, 12, 7]
      .map((f) => message.string(f) && f + ":" + message.string(f))
      .filter(Boolean),
  };
}
// The first attempt is repeated in the list of retries.
function attempts(primary, retries) {
  const first = readUsage(primary);
  const others = retries
    .map((retry) => readUsage(retry.message(2)))
    .filter(Boolean);
  const mirror = others.findIndex(
    (u) =>
      first &&
      u.tokens === first.tokens &&
      u.ids.every((id) => first.ids.includes(id)),
  );
  if (mirror >= 0) others.splice(mirror, 1);
  return [first, ...others];
}

// Newer models are only known by number until Antigravity names them.
const numbered = {
  246: "gemini-2.5-pro",
  312: "gemini-2.5-flash",
  313: "gemini-2.5-flash",
  329: "gemini-2.5-flash",
  330: "gemini-2.5-flash-lite",
  281: "claude-sonnet-4",
  282: "claude-sonnet-4",
  290: "claude-opus-4",
  291: "claude-opus-4",
  333: "claude-sonnet-4-5",
  334: "claude-sonnet-4-5",
  340: "claude-haiku-4-5",
  341: "claude-haiku-4-5",
  342: "gpt-oss-120b",
  1016: "gemini-3.1-pro",
  1018: "gemini-3-flash",
  1020: "gemini-3.5-flash",
  1026: "claude-opus-4-6",
  1035: "claude-sonnet-4-6",
  1036: "gemini-3.1-pro",
  1037: "gemini-3.1-pro",
  1047: "gemini-3-flash",
  1050: "gemini-3.1-flash-lite",
  1071: "gemini-3.6-flash",
  1072: "gemini-3.6-flash",
  1073: "gemini-3.6-flash",
  1084: "gemini-3-flash",
  1132: "gemini-3.5-flash",
  1133: "gemini-3.5-flash",
  1187: "gemini-3.5-flash",
  1298: "gemini-3.7-flash",
  1299: "gemini-3.7-flash",
  1300: "gemini-3.7-flash",
  1318: "gemini-3.8-flash",
  1319: "gemini-3.8-flash",
  1320: "gemini-3.8-flash",
  1402: "claude-opus-5-5",
  1417: "gemini-4-argon",
  1418: "gemini-4-argon",
  1419: "gemini-4-argon",
};
// "Gemini 3.8 Flash (High)" and "gemini-3.8-flash-high" are one model at one effort setting.
function modelName(name, number) {
  const placeholder = name?.match(/^model_placeholder_m(\d+)$/i)?.[1];
  if (placeholder) return numbered[1000 + Number(placeholder)];
  return (
    (name ?? "")
      .toLowerCase()
      .replace(/\s*\(.*$/, "")
      .replace(/\s+/g, "-")
      .replace(/(-thinking|-(extra-)?(low|medium|high)|-xhigh)+$/, "") ||
    numbered[number]
  );
}

// `steps` and `generations` are rows of { idx, data }, `chat` is the chat's own metadata.
export function antigravityUsage(session, steps, generations, chat) {
  const found = [];
  const times = new Map();
  const add = (usages, model, time, fallback) => {
    for (const [i, usage] of usages.entries())
      if (usage)
        found.push({
          time,
          model: model ?? numbered[usage.model],
          tokens: usage.tokens,
          // Only the first attempt may stand for the step itself.
          ids:
            usage.ids.length || i
              ? usage.ids
              : fallback.map((id) => `${session}:${id}`),
        });
  };
  for (const { idx, data } of steps) {
    const step = decode(data);
    const info = step.message(24);
    const time = timestamp(step.message(8) ?? step.message(1));
    times.set(idx, time);
    add(
      attempts(step.message(9), step.messages(28)),
      modelName(info?.string(12) || info?.string(8), info?.number(1)),
      time,
      ["step " + idx],
    );
  }
  let model; // carries over to requests that name none
  for (const { idx, data } of generations) {
    const generation = decode(data);
    const call = generation.message(1);
    if (!call) continue;
    const covers = generation.numbers(2);
    const usages = attempts(call.message(4), call.messages(17));
    model =
      modelName(call.string(19) || call.string(21), call.number(3)) ??
      numbered[usages[0]?.model] ??
      model;
    add(
      usages,
      model,
      timestamp(call.message(9)?.message(4)) || times.get(covers[0]),
      covers.length ? covers.map((step) => "step " + step) : ["call " + idx],
    );
  }
  // The same request is listed with its step and with its generation.
  const requests = new Map();
  for (const usage of found) {
    const same = usage.ids.map((id) => requests.get(id)).find(Boolean);
    if (same) {
      same.tokens = Math.max(same.tokens, usage.tokens);
      same.model ??= usage.model;
      same.time = Math.min(same.time || Infinity, usage.time || Infinity);
    }
    for (const id of usage.ids.length ? usage.ids : [usage])
      requests.set(id, same ?? usage);
  }
  const started = chat ? timestamp(decode(chat).message(2)) : 0;
  return [...new Set(requests.values())]
    .map((usage) => ({
      id: usage.ids[0] ?? `${session}:${usage.time}:${usage.tokens}`,
      time: Number.isFinite(usage.time) && usage.time ? usage.time : started,
      model: usage.model ?? model,
      tokens: usage.tokens,
    }))
    .filter((usage) => usage.time);
}
