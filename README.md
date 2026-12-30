# ClassBridge

A class website for English lessons. The teacher makes classes, adds quizzes, readings, writing tasks, listening tasks, links and online exams, and gives each one to one or more classes. Students join with their name and their class's code, complete the tasks, and the teacher sees the results per class. The interface is in English and Azerbaijani.

- `index.html`: the whole website (one file).
- `setup.sql`: creates the database in Supabase.

## Setup (one time)

1. Create a free project at [supabase.com](https://supabase.com) (Frankfurt region is closest).
2. In **SQL Editor**, paste all of `setup.sql` and press **Run**.
3. In **Authentication → Users → Add user**, create your teacher account (tick "Auto confirm"). The first account that signs in to the site becomes the main teacher.
4. Copy the **Project URL** and the **publishable (anon) key** into the SETUP block at the top of `index.html`.
5. Put the site online, for example by dragging the folder onto [app.netlify.com/drop](https://app.netlify.com/drop).
6. Open the site, click **Create teacher account** (or **Sign in**) on the welcome page, and add your classes under **Class settings**. Each class gets its own name and code.

## Quiz and online exam from PDF (optional, uses AI)

Two buttons use AI to read a PDF or a photo (up to 12 MB):

- **Make from PDF**, inside a new quiz: fills in the questions from a worksheet.
- **Upload mock exam**, on the Materials page: makes **one online exam**. The AI first lists every part (reading, listening, grammar, writing) and how many questions each has. Then it reads each part from just its own pages and copies every question **as text, with its options**, plus the correct answer (from the answer key if the PDF has one). If a part comes back with fewer questions than it should, the page asks the AI again, and still-short parts are named so you can add what is missing. It keeps the exam's own numbers (e.g. 4.1–4.4 for true/false statements), puts each short text (a letter, a notice) above its own question, keeps numbered lists with answers like "2, 3", fills in the listening link if the exam prints one, and cuts the writing task's pictures out of the page. Scanned exams work too: the pages are sharpened and their white margins cut off before the AI reads them. The parts are always put in the usual exam order: **Listening → Short texts → Reading (the long text) → Grammar → Writing**; short texts that the AI puts under the long reading become their own part. In the exam editor you can move parts with ↑ ↓, and **Put the parts in order** fixes an exam that is in a different order. The exam arrives as a hidden draft and opens for you to check.
- Inside an exam, you can edit every question, add or delete questions and parts, and add the recordings for listening parts.

You always check before students see anything. Answers the AI had to guess (because the file had no answer key) are marked in red. A listening part needs its recording added by you.

An online exam can have a time limit. The timer starts when the student presses **Start**, keeps running if they close the page, and sends their answers when time is up. Questions are marked automatically; you grade the writing out of 10 under **Results**.

Setup, one time:

1. Get a free Gemini API key at [aistudio.google.com](https://aistudio.google.com) → **Get API key**.
2. In Supabase, open **Edge Functions** → **Deploy a new function** → **Via Editor**. Name it `quiz-from-pdf`, replace the example code with everything in `supabase/functions/quiz-from-pdf/index.ts`, and press **Deploy**.
3. Open the function → **Details**, turn **off** "Verify JWT" (also called "Enforce JWT verification") and save. New Supabase projects sign logins in a way that check rejects, which shows up as "Could not read that file". The function checks for itself that the caller is the signed-in teacher.
4. In **Edge Functions → Secrets**, add `GEMINI_API_KEY` with your key. Never put this key in `index.html`.
   The function picks the Gemini model itself and moves on to the next one when a model is busy or has used up its free daily limit (on a free key each model allows only some requests a day). You don't need a `GEMINI_MODEL` secret; if you added one with an old model such as `gemini-2.5-flash`, delete it: Google no longer gives that model to new keys.
5. Run all of `setup.sql` again in **SQL Editor** so exams are marked. It keeps your materials, students and results.

Only the signed-in teacher can use the function, so students cannot use up your AI allowance.
If something goes wrong, the message says what to fix; any code in [brackets] is the technical reason. Details are also in **Edge Functions → quiz-from-pdf → Logs**.
If a very long exam fails, split the PDF in two and upload each half.

**Best results: turn on billing for your Gemini key.** On the free plan the best model (Gemini 3 Flash) allows only about 20 requests a day, and one mock exam uses 6–10 of them. After two or three exams in a day the function has to use lighter models, which make more mistakes (the page then tells you to check extra carefully), and when every model's free limit is used up it says so and you have to wait until the next day. To remove these limits, open [Google AI Studio](https://aistudio.google.com) → **Get API key** → **Set up billing** for the project of your key (the key stays the same; nothing to change in Supabase). Each exam then costs only a small amount; you can set a monthly budget in Google Cloud Billing.
On Gemini's free tier Google may use what you send to improve its services, so don't upload files with students' personal details.

## Files (PDF, Word, PowerPoint, pictures, audio, video)

On the **Materials** page, press **Upload files** and pick one or more files (up to 50 MB each). Each file becomes a material for your class, visible straight away; open it to rename it, add more files to it, or remove files. Students see PDFs as pages (on phones too), Word/PowerPoint/Excel in a viewer, pictures, audio and video right on the page, with **Open** and **Download** buttons, and press **Mark as done** when finished. HTML files picked here become HTML activities.

## HTML quizzes and activities (made with AI)

On the **Materials** page, press **Upload HTML activities** and pick one or more `.html` files (up to 5 MB each). Each file becomes its own material, visible to your classes straight away (open it to change the title, classes or file).

Students do the activity inside ClassBridge (the **Full screen** button gives it the whole screen) and press **Finish and send my result**. You see the result on the **Results** page:

- **Exact score and answers**: when you ask the AI to make the quiz, add the sentence shown in the HTML activity editor (there is a **Copy** button). The quiz then sends its score and every answer when the student finishes.
- **Without that sentence**: ClassBridge reads the score the quiz shows at the end (like "Score: 7/10"), the answers the student picked, and saves what the student saw on the last screen, so you can check it yourself.

The file runs in a closed box: it cannot see the student's login or the rest of the site. Put everything (styles, scripts, pictures) inside the one HTML file. After this update, run `setup.sql` again so the scores are kept.

## Where to find students' writing

Open the **Writing** tab (the red number shows how many are waiting). It lists every writing your students sent, from writing tasks and from the writing part of exams: first the ones **waiting for a grade** (oldest first), then the graded ones. Press **Read and grade** to read the text, give a grade out of 10 and a comment, or press **Grade with AI** for a suggestion using your class rubric. The AI is told the exact word count, and the site adds up the AI's points itself, so the suggested grade always matches the points it gave.

## Grading writing with AI

Each class has a **writing rubric** (under **Class settings**, when you add or edit a class). It starts with the four criteria of the 9th-grade story task (Məzmun, Ardıcıllıq / Məntiqi rabitə, Qrammatika, Söz ehtiyatı) and its notes; change it to fit the class.

In **Results**, open a student's writing and press **Grade with AI**: the AI follows the class's rubric (and looks at the task's pictures, for exams) and fills in a grade out of 10 and a comment with a score per criterion, the mistakes with corrections, and a few words for the student. Check it, change anything, then press **Save**. Click a task's name in Results to **Grade all with AI**: every ungraded answer is graded and saved, and you can change any grade afterwards.

The AI's grade is a suggestion: always look it over. Students' texts are sent to Google's Gemini; on the free tier Google may use them to improve its services, but students' names are not sent.

## Teachers

Anyone can make a teacher account: open the site, click **Create teacher account** on the welcome page, enter an email and a password of at least 8 characters, and sign in. Every teacher gets their own empty space with their own classes, materials, students and results; nobody else can see or change them. There is no main teacher.

1. In Supabase, go to **Authentication → Sign In / Providers → Email** and make sure **Allow new users to sign up** is **on**.
2. Turn **Confirm email** **off** (then press **Save**). If it is on, Supabase must send an email for every new account, and its free built-in email sends only about 2 per hour, so sign-up fails with "email rate limit exceeded".

All teachers share your Gemini key, so they also share its free daily AI limit (see above).
Students sign out with the **Sign out** button at the top (useful on a shared computer). To come back they type the same full name and class code, and all their work is still there.
Under **Class settings**, each class has a **Copy student link** button. Send that link to the class: it opens the join page with the class code already filled in.
Class codes must be different across all teachers: the code tells the site which class a student belongs to.
After this update, run `setup.sql` again in **SQL Editor**.

## How it works

- Pick a class at the top of **Materials** or **Results** to see only that class (or **All classes**). A new material goes to the class you picked; tick more classes in the editor to share it.
- Students see only the materials of their own class. A student in two classes uses **Join another class** on their page and types the other code.
- Deleting a class deletes its students and their answers. Materials stay.
- Updating from the one-class version: run `setup.sql` again. Your old class code becomes a class called "My class" with all your students and materials. Rename it under **Class settings**.

- Quizzes are marked by the database, and students can't see the answer key until they submit.
- Each student gets one try per task. The teacher can let them try again from the results table.
- Writing is graded by the teacher out of 10, with a comment.
- A student who types the same name and code on another device gets their work back.
- Free Supabase projects pause after a week with no use. Press **Restore** in Supabase to wake one up.

## Keep the database awake

Supabase pauses a free project after 7 days without activity (your data stays; you can press **Restore project** in Supabase to wake it). To stop it from pausing, let the server touch the database once a day:

1. On the server, run `sudo crontab -e` (choose `nano` if it asks).
2. Add this line at the bottom, then save (Ctrl+O, Enter) and close (Ctrl+X):

   ```
   17 9 * * * sh /var/www/classbridge/keepalive.sh >> /var/log/classbridge-keepalive.log 2>&1
   ```

3. Test it now: `sh /var/www/classbridge/keepalive.sh` should print `Supabase answered 200`.

The script reads the Supabase address and public key from `index.html`, so there is nothing else to fill in.
