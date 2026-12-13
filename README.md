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

## How it works

- Quizzes are marked by the database, and students can't see the answer key until they submit.
- Each student gets one try per task. The teacher can let them try again from the results table.
- Writing is graded by the teacher out of 10, with a comment.
- A student who types the same name and code on another device gets their work back.
- Free Supabase projects pause after a week with no use. Press **Restore** in Supabase to wake one up.
