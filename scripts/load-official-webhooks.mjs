/**
 * Load test of the webhook that Meta calls: signed webhooks at a constant rate,
 * and how long the API takes to answer. Meta asks for a median under 250 ms,
 * with less than 1% over 1 s.
 *
 *   META_APP_SECRET=… node scripts/load-official-webhooks.mjs \
 *     --url=http://localhost:4444 --phone=<phone_number_id> --rate=240 --seconds=60
 *
 * 240 per second is one number that sends at its limit: 80 messages per second,
 * with 3 statuses each. It writes fake messages to the device of that number, so
 * it refuses any address that is not this computer.
 */
import { createHmac, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:4444" },
    phone: { type: "string" },
    rate: { type: "string", default: "240" },
    seconds: { type: "string", default: "60" },
    chats: { type: "string", default: "200" },
  },
});
const secret = process.env.META_APP_SECRET;
const { hostname } = new URL(values.url);
if (!secret || !values.phone) {
  throw new Error("Set META_APP_SECRET and --phone");
}
if (!["localhost", "127.0.0.1"].includes(hostname)) {
  throw new Error("It only runs against this computer");
}

const total = Number(values.rate) * Number(values.seconds);
const times = [];
let failed = 0;

async function post() {
  const user = `BR.load${Math.floor(Math.random() * Number(values.chats))}`;
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: values.phone },
              contacts: [{ user_id: user, profile: { name: "Load" } }],
              messages: [
                {
                  id: `wamid.${randomUUID()}`,
                  from_user_id: user,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "text",
                  text: { body: "load" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  const startedAt = performance.now();
  try {
    const response = await fetch(
      `${values.url}/api/webhooks/whatsapp-official`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Hub-Signature-256": `sha256=${signature}`,
        },
        body,
      },
    );
    await response.text();
    if (!response.ok) failed++;
  } catch {
    failed++;
  }
  times.push(performance.now() - startedAt);
}

const startedAt = performance.now();
const pending = [];
await new Promise((resolve) => {
  const timer = setInterval(() => {
    const due = Math.min(
      Math.floor(
        ((performance.now() - startedAt) / 1000) * Number(values.rate),
      ),
      total,
    );
    while (pending.length < due) pending.push(post());
    if (pending.length < total) return;
    clearInterval(timer);
    resolve();
  }, 5);
});
await Promise.all(pending);

times.sort((a, b) => a - b);
const at = (share) =>
  `${times[Math.min(Math.floor(times.length * share), times.length - 1)].toFixed(1)} ms`;
const slow = times.filter((time) => time > 1000).length;
console.log({
  sent: total,
  failed,
  perSecond: Math.round(total / ((performance.now() - startedAt) / 1000)),
  p50: at(0.5),
  p95: at(0.95),
  p99: at(0.99),
  max: at(1),
  over1s: `${((slow / total) * 100).toFixed(2)}%`,
});
process.exitCode = failed > 0 ? 1 : 0;
