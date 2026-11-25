import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type TimeOfDay = { label: string; from: string; to: string };
type Frequency = "once" | "daily" | "weekly" | "biweekly" | "monthly";

export type Interpretation = {
  intent: "request" | "reminder" | "unknown";
  category_slug: string | null;
  title: string;
  preferred_date: string | null;
  time_of_day: TimeOfDay | null;
  frequency: Frequency;
  clarifying_questions: string[];
  next_action: { type: "create_request" | "create_reminder" | "clarify"; label: string };
  summary: string;
};

// A future AI provider implements the same interface and is returned by selectProvider().
interface AssistantProvider {
  id: string;
  mode: "demo" | "live";
  interpret(text: string, today: Date): Interpretation;
}

const CATEGORIES: { slug: string; name: string; words: string[] }[] = [
  { slug: "einkauf", name: "Einkaufen & Besorgungen", words: ["einkauf", "einkaufen", "supermarkt", "besorg", "apotheke", "lebensmittel"] },
  { slug: "begleitung", name: "Begleitung & Termine", words: ["arzt", "ärzt", "begleit", "termin", "praxis", "behörde", "krankenhaus"] },
  { slug: "haushalt", name: "Hilfe im Haushalt", words: ["putz", "haushalt", "wäsche", "bügeln", "staub", "sauber", "aufräum", "kochen"] },
  { slug: "garten", name: "Garten & Kleinreparaturen", words: ["garten", "rasen", "hecke", "laub", "reparatur", "glühbirne", "schnee"] },
  { slug: "gesellschaft", name: "Gesellschaft & Freizeit", words: ["spazier", "gesellschaft", "vorlesen", "spiel", "unterhalt", "café", "kaffee", "einsam"] },
  { slug: "entlastung", name: "Entlastung für Angehörige", words: ["entlast", "verhinder", "urlaub", "betreuung", "auszeit"] },
];

const REMINDER_WORDS = ["erinner", "tablette", "medikament", "nicht vergessen", "denk an", "denken an", "geburtstag", "müll", "rezept"];
const WEEKDAYS = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];

function berlinToday(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${parts}T12:00:00Z`);
}

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number) {
  const c = new Date(d);
  c.setUTCDate(c.getUTCDate() + n);
  return c;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function parseDate(t: string, today: Date): string | null {
  if (/\bübermorgen\b/.test(t)) return iso(addDays(today, 2));
  if (/\bmorgen\b/.test(t) && !/\bmorgens\b/.test(t)) return iso(addDays(today, 1));
  if (/\bheute\b/.test(t)) return iso(today);
  const m = t.match(/\b(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : today.getUTCFullYear();
    if (year < 100) year += 2000;
    const d = new Date(Date.UTC(year, month - 1, day, 12));
    if (d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      if (!m[3] && d < today) d.setUTCFullYear(year + 1);
      return iso(d);
    }
  }
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}`).test(t)) {
      let diff = (i - today.getUTCDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return iso(addDays(today, diff));
    }
  }
  if (/nächste[nr]? woche/.test(t)) return iso(addDays(today, 8 - (today.getUTCDay() || 7)));
  return null;
}

function parseTime(t: string): TimeOfDay | null {
  const m = t.match(/\bum (\d{1,2})(?::(\d{2}))?\s*(uhr)?\b/);
  if (m) {
    const h = Math.min(19, Math.max(7, Number(m[1])));
    return { label: `ab ${pad(h)}:${m[2] ?? "00"} Uhr`, from: `${pad(h)}:${m[2] ?? "00"}`, to: `${pad(Math.min(h + 2, 21))}:${m[2] ?? "00"}` };
  }
  if (/vormittag|morgens|früh/.test(t)) return { label: "Vormittags", from: "09:00", to: "12:00" };
  if (/mittag(?!s?\w)|mittags/.test(t) && !/nachmittag/.test(t)) return { label: "Mittags", from: "11:00", to: "14:00" };
  if (/nachmittag/.test(t)) return { label: "Nachmittags", from: "14:00", to: "17:00" };
  if (/abend/.test(t)) return { label: "Abends", from: "17:00", to: "19:00" };
  return null;
}

function parseFrequency(t: string): Frequency {
  if (/jeden tag|täglich|jeden morgen|jeden abend/.test(t)) return "daily";
  if (/alle zwei wochen|alle 2 wochen|vierzehntägig|zweiwöchentlich/.test(t)) return "biweekly";
  if (/jeden monat|monatlich|einmal im monat/.test(t)) return "monthly";
  if (/jede woche|wöchentlich|jeden (montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)|regelmäßig/.test(t)) return "weekly";
  return "once";
}

const rulesProvider: AssistantProvider = {
  id: "rules-v1",
  mode: "demo",
  interpret(text, now) {
    const today = berlinToday(now);
    const t = text.toLowerCase();
    const category = CATEGORIES.find((c) => c.words.some((w) => t.includes(w))) ?? null;
    const reminder = REMINDER_WORDS.some((w) => t.includes(w));
    const date = parseDate(t, today);
    const time = parseTime(t);
    let frequency = parseFrequency(t);
    const questions: string[] = [];

    const intent: Interpretation["intent"] = reminder ? "reminder" : category ? "request" : "unknown";

    if (intent === "request") {
      if (frequency === "daily") {
        frequency = "weekly";
        questions.push("Tägliche Hilfe lässt sich noch nicht direkt anfragen. Ist einmal pro Woche in Ordnung?");
      }
      if (!date) questions.push("An welchem Tag soll die Hilfe kommen?");
      if (!time) questions.push("Passt es eher vormittags oder nachmittags?");
    } else if (intent === "reminder") {
      if (!date) questions.push("Ab welchem Tag soll erinnert werden?");
      if (!time) questions.push("Um welche Uhrzeit soll erinnert werden?");
    } else {
      questions.push("Geht es um Hilfe im Alltag (z. B. Einkauf, Haushalt, Begleitung) oder um eine Erinnerung?");
    }

    const title = text.trim().replace(/\s+/g, " ").slice(0, 120);
    const freqText: Record<Frequency, string> = { once: "einmalig", daily: "täglich", weekly: "jede Woche", biweekly: "alle zwei Wochen", monthly: "einmal im Monat" };
    const summary =
      intent === "request"
        ? `Anfrage: ${category!.name}${date ? `, ab ${date.split("-").reverse().join(".")}` : ""}${time ? `, ${time.label}` : ""}, ${freqText[frequency]}.`
        : intent === "reminder"
          ? `Erinnerung: „${title}“${date ? ` ab ${date.split("-").reverse().join(".")}` : ""}${time ? `, ${time.label}` : ""}, ${freqText[frequency]}.`
          : "Ich konnte die Nachricht noch keiner Aufgabe zuordnen.";

    return {
      intent,
      category_slug: category?.slug ?? null,
      title,
      preferred_date: date,
      time_of_day: time,
      frequency,
      clarifying_questions: questions,
      next_action:
        intent === "request"
          ? { type: "create_request", label: "Anfrage vorbereiten" }
          : intent === "reminder"
            ? { type: "create_reminder", label: "Erinnerung vorbereiten" }
            : { type: "clarify", label: "Bitte genauer beschreiben" },
      summary,
    };
  },
};

function selectProvider(): AssistantProvider {
  return rulesProvider;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json({ error: "unauthorized" }, 401);

    const { data: enabled, error: flagError } = await supabase.rpc("feature_enabled", { p_key: "personal_assistant" });
    if (flagError) {
      console.error("flag check failed", flagError);
      return json({ error: "unavailable" }, 503);
    }
    if (enabled !== true) return json({ error: "disabled" }, 403);

    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (text.length < 3 || text.length > 1000) return json({ error: "invalid_text" }, 400);

    const provider = selectProvider();
    return json({ mode: provider.mode, provider: provider.id, interpretation: provider.interpret(text, new Date()) });
  } catch (err) {
    console.error("assistant failed", err);
    return json({ error: "internal" }, 500);
  }
});
