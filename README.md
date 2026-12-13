# ClassBridge

A class website for English lessons. The teacher adds quizzes, readings, writing tasks, listening tasks and links. Students join with their name and a class code, complete the tasks, and the teacher sees the results. The interface is in English and Azerbaijani.

- `index.html`: the whole website (one file).
- `setup.sql`: creates the database in Supabase.

## Setup (one time)

1. Create a free project at [supabase.com](https://supabase.com) (Frankfurt region is closest).
2. In **SQL Editor**, paste all of `setup.sql` and press **Run**.
3. In **Authentication → Users → Add user**, create your teacher account (tick "Auto confirm"). Then turn off "Allow new users to sign up".
4. Copy the **Project URL** and the **publishable (anon) key** into the SETUP block at the top of `index.html`.
5. Put the site online, for example by dragging the folder onto [app.netlify.com/drop](https://app.netlify.com/drop).
6. Open the site, click **Teacher sign-in** at the bottom, and set a class code under **Class settings**.

## Quiz and mock exam from PDF (optional, uses AI)

Two buttons use AI to read a PDF or a photo (up to 12 MB):

- **Make from PDF**, inside a new quiz: fills in the questions from a worksheet.
- **Upload mock exam**, on the Materials page: splits a whole exam into one task per part (reading with its text, listening, grammar, writing). They arrive as hidden drafts.

You always check before students see anything. Answers the AI had to guess (because the file had no answer key) are marked in red. A listening part needs its recording added by you.

Setup, one time:

1. Get a free Gemini API key at [aistudio.google.com](https://aistudio.google.com) → **Get API key**.
2. In Supabase, open **Edge Functions** → **Deploy a new function** → **Via Editor**. Name it `quiz-from-pdf`, replace the example code with everything in `supabase/functions/quiz-from-pdf/index.ts`, and press **Deploy**. Leave "Verify JWT" on.
3. In **Edge Functions → Secrets**, add `GEMINI_API_KEY` with your key. Never put this key in `index.html`.

Only the signed-in teacher can use the function, so students cannot use up your AI allowance.
If a very long exam fails, split the PDF in two and upload each half.
On Gemini's free tier Google may use what you send to improve its services, so don't upload files with students' personal details.

## How it works

- Quizzes are marked by the database, and students can't see the answer key until they submit.
- Each student gets one try per task. The teacher can let them try again from the results table.
- Writing is graded by the teacher out of 10, with a comment.
- A student who types the same name and code on another device gets their work back.
- Free Supabase projects pause after a week with no use. Press **Restore** in Supabase to wake one up.
