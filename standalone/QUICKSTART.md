# expenseit quick start: turn on the receipt scanner (about 3 minutes)

This version runs as a standalone script that opens your sheet by ID.

0. Create a Google Sheet (e.g. "Receipts"). Copy its ID from the URL (`docs.google.com/spreadsheets/d/<ID>/edit`).
1. Open **https://script.new** (signed in as your Gmail account). Name the project "expenseit".
2. Delete what's in `Code.gs`, paste the whole of **standalone/Code.gs**, replace `PASTE_YOUR_SHEET_ID_HERE` with your sheet ID, then press Ctrl/Cmd+S.
3. Click the gear icon (**Project Settings**), tick **Show "appsscript.json" manifest file in editor**. Go back to the editor, open `appsscript.json`, and replace its contents with **standalone/appsscript.json**. Save.
4. At the top, pick the function **start** and press **Run**. Google asks for permission:
   **Review permissions → your account → Advanced → Go to expenseit (unsafe) → Allow.**
   ("Unsafe" only means Google hasn't reviewed a script you wrote yourself.) You'll see it can **view** your email, not change it.

That's it. The first scan fills the Receipts and Summary tabs and keeps going in the background in 1-minute chunks
until your whole mailbox is done. A large mailbox can take an hour or more, and may pause and resume if it hits Gmail's daily limit.
A daily scan at about 6 AM is switched on automatically.

Optional dashboard: in the editor click **+ → HTML**, name it `Dashboard`, paste **Dashboard.html**, save. Then **Deploy → New deployment → Web app**, execute as *Me*, access *Only myself*, then open the URL.
