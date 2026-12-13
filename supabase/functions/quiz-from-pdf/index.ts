// Quiz from PDF: the teacher sends a PDF (or a photo) and Gemini turns it into ClassBridge tasks.
// - mode "quiz": one worksheet of questions → the questions for the quiz being edited.
// - mode "exam": a whole mock exam → its parts (reading, listening, grammar, writing),
//   which the page turns into one online exam, saved as a hidden draft for the teacher to check.
// The Gemini key lives only here, as the GEMINI_API_KEY secret, never in index.html.
// Deploy with "Verify JWT" OFF: new Supabase projects sign logins with keys that check fails on.
// The function checks the caller itself: only the signed-in teacher gets an answer (is_teacher below).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MAX_BYTES = 12 * 1024 * 1024; // the file itself, before base64
const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const QUESTION_RULES = `- Keep each question's wording. Drop numbering like "1." or "a)" from questions and options.
- Multiple choice: kind "mc", the options in "opts" (2 to 6), and "ans" = the 0-based index of the right option.
- Gap fill, one-word or short written answers: kind "short", and "acc" = every acceptable answer separated by " | " (e.g. "went | had gone").
  For a gap, keep the gap in the question as "____".
- If the file has an answer key, use it and set "guessed" to false.
  If it has none, work out the right answer yourself and set "guessed" to true.
- Skip examples that are already answered.`;

const PROMPT_QUIZ = `You turn an English-lesson worksheet into quiz questions for a class website.
Read the whole file. Return every question a student must answer, in order.
${QUESTION_RULES}
- Skip headings, instructions, and essay or long writing tasks.
- "title": a short title for the quiz, from the file's heading or topic.
If you find no questions, return an empty "questions" list.`;

const PROMPT_EXAM = `You turn an English mock exam into tasks for a class website. Read the whole file.
Split it into its parts, in order, one entry in "sections" per part. Each part has a "type":
- "reading": a part with a text to read. Put the full text in "text" (keep paragraphs, separated by blank lines) and its questions in "questions".
- "listening": a part answered while listening to a recording. Put its questions in "questions" (the audio is added later by the teacher).
- "quiz": grammar, vocabulary or any other part with questions but no reading text.
- "writing": an essay, letter or other writing task. Put the full task in "prompt" and the word count it asks for in "minWords" (0 if none). No questions.
For every part: "title" like "Part 2: Reading" (use the exam's own part names), and "instr" = the part's instructions for students.
If a reading part has several texts, make one "reading" section per text.
Questions:
${QUESTION_RULES}
"title" at the top: the exam's name.
If you find nothing, return an empty "sections" list.`;

const QUESTIONS = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      q: { type: 'STRING' },
      kind: { type: 'STRING', enum: ['mc', 'short'] },
      opts: { type: 'ARRAY', items: { type: 'STRING' } },
      ans: { type: 'INTEGER' },
      acc: { type: 'STRING' },
      guessed: { type: 'BOOLEAN' },
    },
    required: ['q', 'kind'],
  },
};

const SCHEMA_QUIZ = {
  type: 'OBJECT',
  properties: { title: { type: 'STRING' }, questions: QUESTIONS },
  required: ['title', 'questions'],
};

const SCHEMA_EXAM = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    sections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING', enum: ['reading', 'listening', 'quiz', 'writing'] },
          title: { type: 'STRING' },
          instr: { type: 'STRING' },
          text: { type: 'STRING' },
          prompt: { type: 'STRING' },
          minWords: { type: 'INTEGER' },
          questions: QUESTIONS,
        },
        required: ['type', 'title'],
      },
    },
  },
  required: ['title', 'sections'],
};

const clip = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

// Never trust the model's output shape: tidy it into what the editor expects.
function tidyQuestions(list: unknown, max: number) {
  return (Array.isArray(list) ? list : []).slice(0, max).flatMap((item: any) => {
    const q = clip(item?.q, 1000);
    if (!q) return [];
    const guess = item?.guessed !== false;
    const opts = (Array.isArray(item?.opts) ? item.opts : []).map((o: unknown) => clip(o, 300)).filter(Boolean).slice(0, 6);
    if (item?.kind === 'mc' && opts.length >= 2) {
      const valid = Number.isInteger(item?.ans) && item.ans >= 0 && item.ans < opts.length;
      return [{ q, kind: 'mc', opts, ans: valid ? item.ans : 0, acc: '', guess: guess || !valid }];
    }
    const acc = clip(item?.acc, 500);
    return [{ q, kind: 'short', opts: ['', ''], ans: 0, acc, guess: guess || !acc }];
  });
}

function tidyQuiz(raw: any) {
  return { title: clip(raw?.title, 120), questions: tidyQuestions(raw?.questions, 100) };
}

function tidyExam(raw: any) {
  const title = clip(raw?.title, 120);
  const sections = (Array.isArray(raw?.sections) ? raw.sections : []).slice(0, 20).flatMap((part: any, i: number) => {
    const type = ['reading', 'listening', 'quiz', 'writing'].includes(part?.type) ? part.type : 'quiz';
    const questions = type === 'writing' ? [] : tidyQuestions(part?.questions, 80);
    const prompt = type === 'writing' ? clip(part?.prompt, 5000) : '';
    if (type === 'writing' ? !prompt : !questions.length) return [];
    return [{
      type,
      title: clip(part?.title, 120) || `Part ${i + 1}`,
      instr: clip(part?.instr, 2000),
      text: type === 'reading' ? clip(part?.text, 30000) : '',
      prompt,
      minWords: type === 'writing' && Number.isInteger(part?.minWords) && part.minWords > 0 ? Math.min(part.minWords, 2000) : 0,
      questions,
    }];
  });
  return { title, sections };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  try {
    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ error: 'no_key' }, 500);

    // Only the signed-in teacher of this class may use it.
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: isTeacher } = await supabase.rpc('is_teacher');
    if (isTeacher !== true) return json({ error: 'not_teacher' }, 403);

    const { file, mime, mode } = await req.json();
    const exam = mode === 'exam';
    if (typeof file !== 'string' || !TYPES.includes(mime)) return json({ error: 'bad_file' }, 400);
    if (file.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) return json({ error: 'too_big' }, 413);

    // Try the chosen model first, then fall back if Google has retired it.
    const models = [...new Set([Deno.env.get('GEMINI_MODEL'), 'gemini-2.5-flash', 'gemini-flash-latest'].filter(Boolean))] as string[];
    const body = JSON.stringify({
      contents: [{ parts: [{ inline_data: { mime_type: mime, data: file } }, { text: exam ? PROMPT_EXAM : PROMPT_QUIZ }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: exam ? SCHEMA_EXAM : SCHEMA_QUIZ,
        temperature: 0.2,
        maxOutputTokens: 65536,
      },
    });
    // Supabase stops a function after about 150 seconds: answer clearly before that.
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 140_000);
    let out: any = null;
    try {
      for (const model of models) {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body,
          signal: stop.signal,
        });
        if (res.ok) { out = await res.json(); break; }
        const err = (await res.text()).slice(0, 500);
        console.error('Gemini', model, res.status, err);
        if (res.status === 404) continue; // model not available: try the next one
        if (res.status === 429) return json({ error: 'busy' }, 429);
        if (res.status === 403 || /API key|API_KEY/i.test(err)) return json({ error: 'bad_key' }, 502);
        return json({ error: 'ai_failed', detail: `Gemini ${res.status}: ${err.slice(0, 200)}` }, 502);
      }
    } catch (e) {
      if (stop.signal.aborted) return json({ error: 'slow' }, 504);
      throw e;
    } finally {
      clearTimeout(timer);
    }
    if (!out) return json({ error: 'ai_failed', detail: `no Gemini model available (${models.join(', ')})` }, 502);

    const cand = out?.candidates?.[0];
    const finish = cand?.finishReason ?? '';
    if (out?.promptFeedback?.blockReason || ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(finish)) {
      return json({ error: 'blocked', detail: out?.promptFeedback?.blockReason || finish }, 422);
    }
    const text = cand?.content?.parts?.filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('') ?? '';
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
    } catch {
      if (finish === 'MAX_TOKENS') return json({ error: 'too_long' }, 422);
      return json({ error: 'ai_failed', detail: `unreadable answer (${finish || 'no text'})` }, 502);
    }

    return json(exam ? tidyExam(parsed) : tidyQuiz(parsed));
  } catch (error) {
    console.error(error);
    return json({ error: 'server', detail: String((error as Error)?.message ?? error).slice(0, 200) }, 500);
  }
});
