# Sports Edge - Setup & Runbook

This guide explains how to set up your free sports analysis app in Google Sheets.

## Prerequisites
*   A Google account.
*   An API Key from [The Odds API](https://the-odds-api.com/) (Free plan).

## Part 1: Initial Setup (Do this once)

### 1. Create the Google Sheet
1.  Go to [sheets.new](https://sheets.new) to create a blank Google Sheet.
2.  Name it **"Sports Edge"**.
3.  Create three tabs (at the bottom) with these exact names:
    *   `settings`
    *   `odds_raw`
    *   `picks`

### 2. Add the Code
1.  In the Sheet, click **Extensions** > **Apps Script**.
2.  A new tab will open. Delete any code in `Code.gs`.
3.  Copy the entire content of the provided `Code.js` file.
4.  Paste it into the script editor.
5.  Click the **Save** icon (floppy disk) or press `Ctrl+S`. Name the project "Sports Edge Script".

### 3. Add your API Key (Securely)
1.  In the Apps Script editor, click the **Project Settings** icon (gear ⚙️) on the left sidebar.
2.  Scroll down to the **Script Properties** section.
3.  Click **Add script property**.
4.  **Property**: Enter `ODDS_API_KEY` (exact spelling).
5.  **Value**: Paste your API key from The Odds API (e.g., `25219daf...`).
6.  Click **Save script properties**.

### 4. Initialize the Menu
1.  Go back to the **Editor** (code icon `< >`).
2.  From the dropdown menu in the toolbar (it might say `askForTop3`), select `onOpen`.
3.  Click **Run**.
4.  **Authorization**: You will see a "Authorization Required" popup.
    *   Click **Review Permissions**.
    *   Choose your Google account.
    *   You might see "Google hasn't verified this app" (since you just wrote it). Click **Advanced** > **Go to Sports Edge Script (unsafe)**.
    *   Click **Allow**.
5.  Go back to your Google Sheet tab. You should now see a new menu item: **Sports Edge** (to the right of Help).

---

## Part 2: How to Run It

### 1. Ask for Top 3
1.  Click **Sports Edge** > **Ask for Top 3**.
2.  A box will appear asking for your query.
3.  Type one of the examples below and press **OK**.

### Sample Queries
*   **"NBA spreads next 6h"** (Finds best NBA spread value for games starting soon)
*   **"NFL totals today"** (Finds best Over/Under value for today's NFL games)
*   **"MLB moneylines tonight"** (Finds best Moneyline value for tonight's baseball)

### 2. View Results
1.  Wait a few seconds (you'll see a "Fetching odds..." message).
2.  Once finished, the **picks** tab will update.
3.  Look for the **EV per $100** column. The top rows are your best mathematical edges!

### 3. (Optional) Auto-Refresh Scheduler
To have the sheet automatically update the "last query" every 15 minutes:
1.  In the Apps Script editor, click the **Triggers** icon (alarm clock ⏰) on the left.
2.  Click **+ Add Trigger** (bottom right).
3.  **Choose which function to run**: `autoRefresh`.
    *   *Note*: `askForTop3` normally prompts for UI input. For automation, you might need a separate function that reads from `settings` without prompting.
    *   **Modification**: Go back to `Code.gs` and add this function at the bottom:
        ```javascript
        function autoRefresh() {
          var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('settings');
          var lastQuery = sheet.getRange("B1").getValue();
          if (lastQuery) {
            // Re-run logic without UI prompt
            var parsed = parseQuery_(lastQuery);
            var oddsData = getOdds_(parsed.sportKey, parsed.marketKey);
            if (oddsData && oddsData.length > 0) {
              var top3 = computeTop3_(oddsData, parsed.marketKey, parsed.horizonHours);
              writePicks_(top3);
            }
          }
        }
        ```
    *   Save the script.
4.  Now back in **Triggers**:
    *   **Choose which function to run**: `autoRefresh`.
    *   **Select event source**: `Time-driven`.
    *   **Select type of time based trigger**: `Minutes timer`.
    *   **Select minute interval**: `Every 15 minutes`.
5.  Click **Save**.

---

## Part 3: Advanced Features (Props & Stats)

### 1. Add the New Code
1.  In the Apps Script editor, click the **+** icon next to **Files** and select **Script**.
2.  Name it `Props`.
3.  Copy the content of `Props.js` and paste it into the new file.
4.  Repeat for `Stats.js` (name the file `Stats`).

### 2. Add BallDon'tLie API Key (for Stats)
1.  Go to **Project Settings** > **Script Properties**.
2.  Add `BALLDONTLIE_API_KEY` with your key.
3.  Save.

### 3. Using the New Features
*   **Ask for Props**: Click **Sports Edge** > **Ask for Props (NBA)**.
    *   Try: "NBA points next 6h" or "NBA assists today".
*   **Toggle Stat Model**: Click **Sports Edge** > **Toggle Stat Model**.
    *   This switches the math engine to use BallDon'tLie projections instead of just consensus.
    *   Click again to switch back.

---

## Troubleshooting

*   **"No games found..."**: This means there are no games matching your criteria in the time window. Try a wider window (e.g., "NBA spreads next 24h").
*   **"Invalid API Key"**: Double-check Part 1, Step 3. Make sure there are no extra spaces in the key.
*   **"API Rate Limit Exceeded"**: You hit the monthly limit of the free plan (500 requests). Wait until next month or upgrade.
*   **Menu didn't appear**: Refresh the Google Sheet page.

## Compliance Notice
*   **California Users**: This tool is for educational and analysis purposes only. No wagering links are provided.
