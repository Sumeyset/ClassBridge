// Quiz from PDF: the teacher sends a PDF (or a photo) and Gemini turns it into ClassBridge tasks.
// - mode "quiz": one worksheet of questions → the questions for the quiz being edited.
// - mode "outline": a whole mock exam → the list of its parts (reading, listening, grammar, writing).
// - mode "part": one of those parts, read in full. The page asks for each part in turn, so a long
//   exam is never squeezed into one answer, then builds one online exam for the teacher to check.
// - mode "exam": the whole exam in one answer (older pages).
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

const TYPE_RULES = `Part types:
- "reading": a part with a text to read and questions about it.
- "listening": a part answered while listening to a recording.
- "quiz": grammar, vocabulary, use of English, or any other part with questions but no reading text.
- "writing": an essay, letter, email, story or other writing task.`;

const PROMPT_OUTLINE = `You are given an English mock exam. List EVERY part of it, in order, from the first page to the last.
${TYPE_RULES}
Exams usually have reading, listening, grammar/vocabulary and writing parts: look for all of them and do not skip any.
If a reading part has several separate texts, list each text as its own part.
Do not list an answer key, a mark scheme or a recording transcript as a part.
"pages": the page numbers of the file where this part is (1 = the first page), including pages with its texts, pictures and questions.
For each part give "type", "title" (use the exam's own name, e.g. "Part 2: Reading") and "where": a short note on how to find it
(its heading, page number and question numbers, e.g. "page 3, heading 'Reading Part 2', questions 6-10").
"title" at the top: the exam's name. "keyPages": the page numbers of the answer key, if the file has one (else an empty list).
Do not copy any questions or texts yet.`;

const SCHEMA_OUTLINE = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    keyPages: { type: 'ARRAY', items: { type: 'INTEGER' } },
    parts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING', enum: ['reading', 'listening', 'quiz', 'writing'] },
          title: { type: 'STRING' },
          where: { type: 'STRING' },
          pages: { type: 'ARRAY', items: { type: 'INTEGER' } },
        },
        required: ['type', 'title', 'where', 'pages'],
      },
    },
  },
  required: ['title', 'parts', 'keyPages'],
};

const promptPart = (part: { type: string; title: string; where: string }, pagesOnly: boolean) => `${pagesOnly
  ? 'You are given the pages of one part of an English mock exam (and maybe its answer key).'
  : 'You are given an English mock exam.'}
Students will see these pages as pictures, next to the answer boxes you make, so pictures and layout are not lost.
Copy out ONLY this one part, and nothing from other parts:
- title: ${part.title}
- type: ${part.type}
- where to find it: ${part.where}
${TYPE_RULES}
Give "type" (normally "${part.type}"), "title", and "instr" = the part's instructions for students.
- reading: put the full text in "text" (keep paragraphs, separated by blank lines) and all its questions in "questions".
- listening: put all its questions in "questions" (the teacher adds the recording later).
- quiz: put all its questions in "questions".
- writing: put the full task in "prompt" and the word count it asks for in "minWords" (0 if none). No questions.
Make one question for EVERY numbered question or gap in the part: count them and do not stop early.
If a question is about a picture, keep its wording (e.g. "What does the man buy?") and its options.
Questions:
${QUESTION_RULES}`;

const SCHEMA_PART = SCHEMA_EXAM.properties.sections.items;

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

const TYPES_PART = ['reading', 'listening', 'quiz', 'writing'];

function tidyPart(part: any, i: number, fallbackType = 'quiz') {
  const type = TYPES_PART.includes(part?.type) ? part.type : fallbackType;
  return {
    type,
    title: clip(part?.title, 120) || `Part ${i + 1}`,
    instr: clip(part?.instr, 2000),
    text: type === 'reading' ? clip(part?.text, 30000) : '',
    prompt: type === 'writing' ? clip(part?.prompt, 5000) : '',
    minWords: type === 'writing' && Number.isInteger(part?.minWords) && part.minWords > 0 ? Math.min(part.minWords, 2000) : 0,
    questions: type === 'writing' ? [] : tidyQuestions(part?.questions, 80),
  };
}

function tidyExam(raw: any) {
  const title = clip(raw?.title, 120);
  const sections = (Array.isArray(raw?.sections) ? raw.sections : []).slice(0, 20)
    .map((part: any, i: number) => tidyPart(part, i))
    .filter((p: any) => p.questions.length || p.text || p.prompt || p.instr);
  return { title, sections };
}

function tidyOutline(raw: any) {
  const parts = (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, 20).map((p: any, i: number) => ({
    type: TYPES_PART.includes(p?.type) ? p.type : 'quiz',
    title: clip(p?.title, 120) || `Part ${i + 1}`,
    where: clip(p?.where, 300),
    pages: [...new Set((Array.isArray(p?.pages) ? p.pages : []).filter((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 500))].slice(0, 15),
  }));
  const keyPages = [...new Set((Array.isArray(raw?.keyPages) ? raw.keyPages : []).filter((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 500))].slice(0, 6);
  return { title: clip(raw?.title, 120), keyPages, parts };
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

    const { file, mime, mode, part, images } = await req.json();
    // Instead of the whole file, the page may send just the pages of one part, as pictures.
    const pics = (Array.isArray(images) ? images : []).slice(0, 15)
      .filter((x: any) => typeof x?.data === 'string' && ['image/jpeg', 'image/png', 'image/webp'].includes(x?.mime));
    if (pics.reduce((n: number, x: any) => n + x.data.length, 0) > Math.ceil(MAX_BYTES / 3) * 4) return json({ error: 'too_big' }, 413);
    const exam = mode === 'exam';
    let prompt = PROMPT_QUIZ, schema: unknown = SCHEMA_QUIZ;
    let partInfo = { type: 'quiz', title: '', where: '' };
    if (exam) { prompt = PROMPT_EXAM; schema = SCHEMA_EXAM; }
    if (mode === 'outline') { prompt = PROMPT_OUTLINE; schema = SCHEMA_OUTLINE; }
    if (mode === 'part') {
      partInfo = {
        type: TYPES_PART.includes(part?.type) ? part.type : 'quiz',
        title: clip(part?.title, 120),
        where: clip(part?.where, 300),
      };
      if (!partInfo.title) return json({ error: 'bad_file' }, 400);
      prompt = promptPart(partInfo, pics.length > 0); schema = SCHEMA_PART;
    }
    if (!pics.length) {
      if (typeof file !== 'string' || !TYPES.includes(mime)) return json({ error: 'bad_file' }, 400);
      if (file.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) return json({ error: 'too_big' }, 413);
    }
    const media = pics.length
      ? pics.map((x: any) => ({ inline_data: { mime_type: x.mime, data: x.data } }))
      : [{ inline_data: { mime_type: mime, data: file } }];

    // Try the chosen model first. If Google says a model is overloaded (503/500/429) or retired (404),
    // move on to the next one; after a full round, wait a little and try the round again while time is left.
    const models = [...new Set([
      Deno.env.get('GEMINI_MODEL'), 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest',
    ].filter(Boolean))] as string[];
    const body = JSON.stringify({
      contents: [{ parts: [...media, { text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: schema,
        temperature: 0.2,
        maxOutputTokens: 65536,
      },
    });
    // Supabase stops a function after about 150 seconds: answer clearly before that.
    const started = Date.now();
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 140_000);
    let out: any = null, busy = false;
    try {
      for (let round = 0; round < 3 && !out; round++) {
        if (round) {
          if (Date.now() - started > 60_000) break; // not enough time left for another round
          await new Promise((ok) => setTimeout(ok, 4000 * round));
        }
        busy = false;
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
          if (res.status === 404) continue; // model not available
          if ([429, 500, 503].includes(res.status)) { busy = true; continue; } // overloaded: try another model
          if (res.status === 403 || /API key|API_KEY/i.test(err)) return json({ error: 'bad_key' }, 502);
          return json({ error: 'ai_failed', detail: `Gemini ${res.status}: ${err.slice(0, 200)}` }, 502);
        }
        if (!busy) break; // nothing was merely busy: another round will not help
      }
    } catch (e) {
      if (stop.signal.aborted) return json({ error: 'slow' }, 504);
      throw e;
    } finally {
      clearTimeout(timer);
    }
    if (!out && busy) return json({ error: 'busy' }, 503);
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

    if (mode === 'outline') return json(tidyOutline(parsed));
    if (mode === 'part') return json(tidyPart(parsed, 0, partInfo.type));
    return json(exam ? tidyExam(parsed) : tidyQuiz(parsed));
  } catch (error) {
    console.error(error);
    return json({ error: 'server', detail: String((error as Error)?.message ?? error).slice(0, 200) }, 500);
  }
});
