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
6. Open the site, click **Teacher sign-in** at the bottom, and add your classes under **Class settings**. Each class gets its own name and code.

## Quiz and online exam from PDF (optional, uses AI)

Two buttons use AI to read a PDF or a photo (up to 12 MB):

- **Make from PDF**, inside a new quiz: fills in the questions from a worksheet.
- **Upload mock exam**, on the Materials page: turns a whole exam into **one online exam** with all its parts (reading with its text, listening, grammar, writing). It arrives as a hidden draft and opens for you to check. Inside the exam you can press **Read the exam PDF with AI** to read the file again. Each page of the PDF becomes a picture (in your browser, free, no AI), and students see the real exam pages of each part next to the answer boxes, so pictures and layout are never lost. Pages that belong to no part, like the answer key, are not shown to students. Under each part you can change which pages it shows, and **Add answer boxes** makes, for example, questions 9 to 12 with A–D in one click. The AI first lists every part of the exam, then reads each part from just its own pages, so long exams don't lose parts. A part it could not read is kept empty and named in the message, for you to fill in or read again.

You always check before students see anything. Answers the AI had to guess (because the file had no answer key) are marked in red. A listening part needs its recording added by you.

An online exam can have a time limit. The timer starts when the student presses **Start**, keeps running if they close the page, and sends their answers when time is up. Questions are marked automatically; you grade the writing out of 10 under **Results**.

Setup, one time:

1. Get a free Gemini API key at [aistudio.google.com](https://aistudio.google.com) → **Get API key**.
2. In Supabase, open **Edge Functions** → **Deploy a new function** → **Via Editor**. Name it `quiz-from-pdf`, replace the example code with everything in `supabase/functions/quiz-from-pdf/index.ts`, and press **Deploy**.
3. Open the function → **Details**, turn **off** "Verify JWT" (also called "Enforce JWT verification") and save. New Supabase projects sign logins in a way that check rejects, which shows up as "Could not read that file". The function checks for itself that the caller is the signed-in teacher.
4. In **Edge Functions → Secrets**, add `GEMINI_API_KEY` with your key. Never put this key in `index.html`.
5. Run all of `setup.sql` again in **SQL Editor** so exams are marked. It keeps your materials, students and results.

Only the signed-in teacher can use the function, so students cannot use up your AI allowance.
If something goes wrong, the message says what to fix; any code in [brackets] is the technical reason. Details are also in **Edge Functions → quiz-from-pdf → Logs**.
If a very long exam fails, split the PDF in two and upload each half.
On Gemini's free tier Google may use what you send to improve its services, so don't upload files with students' personal details.

## Several teachers

Each teacher sees only their own classes, materials, students and results.

1. The main teacher (the first account that signed in) opens **Class settings → Teachers** and adds the other teacher's name and email.
2. In Supabase, go to **Authentication → Sign In / Providers**: turn **on** "Allow new users to sign up", and turn **off** "Confirm email" (unless you have set up your own email sending).
3. The new teacher opens the site, clicks **Teacher sign-in → Create teacher account**, and uses that email with a password of at least 8 characters.

People whose email is not on the list can make an account but get no access. If you prefer to keep sign-ups off, make the new teacher's account yourself in **Authentication → Users → Add user** with the same email (tick "Auto confirm"), and give them the password.

Class codes must be different across all teachers: the code tells the site which class a student belongs to.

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
