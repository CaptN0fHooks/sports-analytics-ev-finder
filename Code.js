/**
 * Sports Edge - Google Sheets Sports Analysis App
 * 
 * This script fetches odds from The Odds API, calculates consensus probabilities,
 * identifies value bets (EV), and presents the Top 3 picks.
 * 
 * SETUP INSTRUCTIONS:
 * 1. Go to Project Settings (gear icon) > Script Properties.
 * 2. Add property: ODDS_API_KEY with your API key.
 */

// --- CONFIGURATION ---
var CONFIG = {
    API_BASE_URL: 'https://api.the-odds-api.com/v4/sports',
    SHEET_NAMES: {
        SETTINGS: 'settings',
        ODDS_RAW: 'odds_raw',
        PICKS: 'picks'
    },
    DEFAULT_HORIZON_HOURS: 24,
    // Mapping user friendly terms to API keys
    SPORTS_MAP: {
        'nba': 'basketball_nba',
        'nfl': 'americanfootball_nfl',
        'mlb': 'baseball_mlb'
    },
    MARKETS_MAP: {
        'moneyline': 'h2h',
        'spreads': 'spreads',
        'totals': 'totals'
    }
};

// --- MENU & UI ---

/**
 * Adds the "Sports Edge" menu to the Google Sheet on open.
 */
function onOpen() {
    var ui = SpreadsheetApp.getUi();
    ui.createMenu('Sports Edge')
        .addItem('Ask for Top 3', 'askForTop3')
        .addSeparator()
        .addItem('Ask for Props (NBA)', 'askForProps')
        .addItem('Toggle Stat Model', 'toggleProjections')
        .addToUi();
}

function askForTop3() {
    var ui = SpreadsheetApp.getUi();

    // 1. Prompt User
    var response = ui.prompt(
        'Sports Edge',
        'Enter query (e.g., "NBA spreads next 6h", "NFL totals today"):',
        ui.ButtonSet.OK_CANCEL
    );

    if (response.getSelectedButton() == ui.Button.CANCEL) {
        return;
    }

    var query = response.getResponseText();
    if (!query) {
        ui.alert('Please enter a valid query.');
        return;
    }

    // 2. Save Query to Settings
    saveSetting_('last_query', query);

    try {
        // 3. Parse Query
        var parsed = parseQuery_(query);
        SpreadsheetApp.getActive().toast('Fetching odds for ' + parsed.sportKey + '...', 'Sports Edge');

        // 4. Fetch Odds
        var oddsData = getOdds_(parsed.sportKey, parsed.marketKey);

        if (!oddsData || oddsData.length === 0) {
            ui.alert('No games found for ' + parsed.sportKey + ' in the upcoming window.');
            return;
        }

        // 5. Compute Top 3
        var top3 = computeTop3_(oddsData, parsed.marketKey, parsed.horizonHours);

        // 6. Write Results
        writePicks_(top3);

        SpreadsheetApp.getActive().toast('Top 3 updated!', 'Sports Edge');

    } catch (e) {
        Logger.log(e);
        ui.alert('Error: ' + e.message);
    }
}

// --- DATA FETCHING ---

/**
 * Calls The Odds API to get odds for a specific sport and market.
 * @param {string} sportKey - API sport key (e.g., 'basketball_nba')
 * @param {string} marketKey - API market key (e.g., 'h2h', 'spreads')
 * @return {Array} JSON response from API
 */
function getOdds_(sportKey, marketKey) {
    var apiKey = PropertiesService.getScriptProperties().getProperty('ODDS_API_KEY');
    if (!apiKey) {
        throw new Error('Missing API Key. Please set ODDS_API_KEY in Script Properties.');
    }

    // Region 'us' for US books, 'eu' or 'uk' could be options but we default to US for this app.
    // We use 'us' region to get relevant books.
    var region = 'us';

    var url = CONFIG.API_BASE_URL + '/' + sportKey + '/odds' +
        '?apiKey=' + apiKey +
        '&regions=' + region +
        '&markets=' + marketKey +
        '&oddsFormat=american'; // We work with American odds initially

    var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    var code = response.getResponseCode();
    var text = response.getContentText();

    if (code !== 200) {
        var errorMsg = 'API Error (' + code + '): ' + text;
        if (code === 401) errorMsg = 'Invalid API Key.';
        if (code === 429) errorMsg = 'API Rate Limit Exceeded.';
        throw new Error(errorMsg);
    }

    var data = JSON.parse(text);

    // Optional: Log raw data to 'odds_raw' tab for debugging
    logRawData_(data);

    return data;
}

// --- CORE LOGIC & MATH ---

/**
 * Processes odds data to find the best value bets.
 * @param {Array} oddsData - Raw API data
 * @param {string} marketKey - 'h2h', 'spreads', or 'totals'
 * @param {number} horizonHours - Filter games starting within this many hours
 * @return {Array} Top 3 picks sorted by EV
 */
function computeTop3_(oddsData, marketKey, horizonHours) {
    var allPicks = [];
    var now = new Date();
    var horizonMs = horizonHours * 60 * 60 * 1000;

    // Iterate through each game
    for (var i = 0; i < oddsData.length; i++) {
        var game = oddsData[i];
        var startTime = new Date(game.commence_time);

        // Filter by time horizon
        if (startTime - now > horizonMs || startTime < now) {
            continue;
        }

        // Process markets for this game
        // We need to aggregate probabilities across all books to find consensus
        var outcomesMap = {}; // Key: selection name (e.g., "Lakers", "Over 220.5"), Value: [implied_probs]

        // 1. First Pass: Collect all implied probabilities for consensus
        if (!game.bookmakers) continue;

        game.bookmakers.forEach(function (book) {
            book.markets.forEach(function (market) {
                if (market.key !== marketKey) return;

                market.outcomes.forEach(function (outcome) {
                    // Normalize selection name for consensus grouping
                    // For spreads/totals, we need to group by point/line as well
                    var selectionKey = getSelectionKey_(outcome, marketKey);

                    if (!outcomesMap[selectionKey]) {
                        outcomesMap[selectionKey] = [];
                    }

                    var implied = americanToImplied_(outcome.price);
                    outcomesMap[selectionKey].push(implied);
                });
            });
        });

        // 2. Second Pass: Calculate EV for each book's offer
        game.bookmakers.forEach(function (book) {
            book.markets.forEach(function (market) {
                if (market.key !== marketKey) return;

                market.outcomes.forEach(function (outcome) {
                    var selectionKey = getSelectionKey_(outcome, marketKey);
                    var probs = outcomesMap[selectionKey];

                    if (!probs || probs.length < 2) return; // Need at least a few books for consensus

                    var consensusProb = median_(probs);
                    var myImpliedProb = americanToImplied_(outcome.price);

                    // Edge = Consensus Win % - Book Implied %
                    var edge = consensusProb - myImpliedProb;

                    // EV calculation
                    // EV = (Win% * Profit) - (Loss% * Stake)
                    // We calculate per $100 stake
                    var profit100 = calculateProfit_(outcome.price, 100);
                    var ev = (consensusProb * profit100) - ((1 - consensusProb) * 100);

                    if (ev > 0) { // Only positive EV
                        allPicks.push({
                            league: game.sport_title,
                            game: game.away_team + ' @ ' + game.home_team,
                            pick: fmtPick_(outcome, marketKey),
                            book: book.title,
                            consensus: consensusProb,
                            edge: edge,
                            ev: ev,
                            start: startTime
                        });
                    }
                });
            });
        });
    }

    // Sort by EV descending
    allPicks.sort(function (a, b) {
        return b.ev - a.ev;
    });

    // Return top 3
    return allPicks.slice(0, 3);
}

// --- HELPERS ---

/**
 * Parses the natural language query.
 * Defaults to NBA spreads next 24h if unclear.
 */
function parseQuery_(query) {
    var q = query.toLowerCase();
    var sportKey = 'basketball_nba'; // Default
    var marketKey = 'spreads'; // Default
    var horizon = CONFIG.DEFAULT_HORIZON_HOURS;

    // Detect Sport
    if (q.indexOf('nfl') > -1) sportKey = CONFIG.SPORTS_MAP['nfl'];
    else if (q.indexOf('mlb') > -1) sportKey = CONFIG.SPORTS_MAP['mlb'];

    // Detect Market
    if (q.indexOf('total') > -1 || q.indexOf('over') > -1 || q.indexOf('under') > -1) marketKey = CONFIG.MARKETS_MAP['totals'];
    else if (q.indexOf('money') > -1 || q.indexOf('ml') > -1) marketKey = CONFIG.MARKETS_MAP['moneyline'];

    // Detect Horizon
    if (q.indexOf('today') > -1 || q.indexOf('tonight') > -1) horizon = 24;
    else if (q.indexOf('next 6h') > -1) horizon = 6;
    else if (q.indexOf('next 12h') > -1) horizon = 12;

    return {
        sportKey: sportKey,
        marketKey: marketKey,
        horizonHours: horizon
    };
}

/**
 * Converts American odds (e.g., -110, +150) to implied probability (0-1).
 */
function americanToImplied_(odds) {
    if (odds > 0) {
        return 100 / (odds + 100);
    } else {
        return (-odds) / (-odds + 100);
    }
}

/**
 * Calculates profit for a given stake and American odds.
 */
function calculateProfit_(odds, stake) {
    if (odds > 0) {
        return stake * (odds / 100);
    } else {
        return stake * (100 / -odds);
    }
}

/**
 * Calculates the median of an array of numbers.
 */
function median_(values) {
    if (values.length === 0) return 0;
    values.sort(function (a, b) { return a - b; });
    var half = Math.floor(values.length / 2);
    if (values.length % 2) return values[half];
    return (values[half - 1] + values[half]) / 2.0;
}

/**
 * Generates a unique key for grouping outcomes (e.g., "Lakers -5.5" or "Over 220.5").
 */
function getSelectionKey_(outcome, marketKey) {
    if (marketKey === 'h2h') {
        return outcome.name;
    } else if (marketKey === 'spreads' || marketKey === 'totals') {
        // For spreads/totals, the point matters. 
        // e.g. "Lakers -5.5" is different from "Lakers -6.0"
        // We group strictly by point for consensus in this MVP.
        return outcome.name + ' ' + (outcome.point > 0 ? '+' + outcome.point : outcome.point);
    }
    return outcome.name;
}

/**
 * Formats the pick string for display.
 */
function fmtPick_(outcome, marketKey) {
    var price = outcome.price > 0 ? '+' + outcome.price : outcome.price;
    if (marketKey === 'h2h') {
        return outcome.name + ' (' + price + ')';
    } else {
        var point = outcome.point > 0 ? '+' + outcome.point : outcome.point;
        return outcome.name + ' ' + point + ' (' + price + ')';
    }
}

/**
 * Writes the Top 3 picks to the 'picks' tab.
 */
function writePicks_(picks) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEET_NAMES.PICKS);

    if (!sheet) {
        sheet = ss.insertSheet(CONFIG.SHEET_NAMES.PICKS);
    }

    // Clear previous content but keep headers if possible, or just clear all
    sheet.clear();

    // Add Banner
    var bannerRange = sheet.getRange("A1:H1");
    bannerRange.merge();
    bannerRange.setValue("Advisory only. No wagering. CA user context.");
    bannerRange.setBackground("#fff2cc"); // Light yellow
    bannerRange.setFontWeight("bold");
    bannerRange.setHorizontalAlignment("center");

    // Add Headers
    var headers = [['League', 'Game', 'Pick', 'Book', 'Consensus %', 'Edge %', 'EV per $100', 'Starts (Local)']];
    sheet.getRange("A2:H2").setValues(headers).setFontWeight("bold").setBackground("#efefef");

    if (picks.length === 0) {
        sheet.getRange("A3").setValue("No value bets found matching criteria.");
        return;
    }

    // Prepare rows
    var rows = picks.map(function (p) {
        return [
            p.league,
            p.game,
            p.pick,
            p.book,
            (p.consensus * 100).toFixed(1) + '%',
            (p.edge * 100).toFixed(1) + '%',
            '$' + p.ev.toFixed(2),
            p.start
        ];
    });

    sheet.getRange(3, 1, rows.length, 8).setValues(rows);

    // Auto-resize columns
    sheet.autoResizeColumns(1, 8);
}

/**
 * Helper to save settings.
 */
function saveSetting_(key, value) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEET_NAMES.SETTINGS);
    if (!sheet) {
        sheet = ss.insertSheet(CONFIG.SHEET_NAMES.SETTINGS);
        sheet.getRange("A1").setValue("last_query");
    }

    if (key === 'last_query') {
        sheet.getRange("B1").setValue(value);
    }
}

/**
 * Helper to log raw data.
 */
function logRawData_(data) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEET_NAMES.ODDS_RAW);
    if (!sheet) {
        sheet = ss.insertSheet(CONFIG.SHEET_NAMES.ODDS_RAW);
    }
    sheet.clear();
    sheet.getRange(1, 1).setValue(JSON.stringify(data, null, 2));
}
