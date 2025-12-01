/**
 * Props Module - Player Props Analysis
 * 
 * Extends Sports Edge to handle player props (Points, Assists, Rebounds).
 * 
 * USAGE:
 * 1. Copy this code into a new file in Apps Script named "Props.gs".
 * 2. In Code.gs, update onOpen() to include 'Ask for Props'.
 */

var PROPS_CONFIG = {
    MARKETS: {
        'points': 'player_points',
        'assists': 'player_assists',
        'rebounds': 'player_rebounds'
    }
};

/**
 * Entry point for Props analysis.
 */
function askForProps() {
    var ui = SpreadsheetApp.getUi();

    // Prompt for Prop Type
    var response = ui.prompt(
        'Player Props',
        'Enter prop type (points, assists, rebounds) and horizon (e.g., "NBA points next 6h"):',
        ui.ButtonSet.OK_CANCEL
    );

    if (response.getSelectedButton() == ui.Button.CANCEL) return;

    var query = response.getResponseText().toLowerCase();
    if (!query) return;

    // Save query
    saveSetting_('last_props_query', query);

    try {
        // Parse
        var propType = 'points'; // default
        if (query.indexOf('assist') > -1) propType = 'assists';
        if (query.indexOf('rebound') > -1) propType = 'rebounds';

        var marketKey = PROPS_CONFIG.MARKETS[propType];
        var horizon = 24;
        if (query.indexOf('next 6h') > -1) horizon = 6;

        SpreadsheetApp.getActive().toast('Fetching ' + propType + ' props...', 'Sports Edge');

        // Fetch Odds (NBA only for MVP)
        var oddsData = getOdds_('basketball_nba', marketKey);

        if (!oddsData || oddsData.length === 0) {
            ui.alert('No props found.');
            return;
        }

        // Compute Top 3 Props
        var top3 = computeTop3Props_(oddsData, marketKey, horizon);

        // Write Results
        writePicks_(top3); // Re-use the main write function as the structure is compatible

        SpreadsheetApp.getActive().toast('Top 3 Props updated!', 'Sports Edge');

    } catch (e) {
        Logger.log(e);
        ui.alert('Error: ' + e.message);
    }
}

/**
 * Specialized compute logic for Props.
 * Handles the specific structure of player prop outcomes.
 */
function computeTop3Props_(oddsData, marketKey, horizonHours) {
    var allPicks = [];
    var now = new Date();
    var horizonMs = horizonHours * 60 * 60 * 1000;

    for (var i = 0; i < oddsData.length; i++) {
        var game = oddsData[i];
        var startTime = new Date(game.commence_time);
        if (startTime - now > horizonMs || startTime < now) continue;

        // Map: Player Name + Line -> [Implied Probs]
        // e.g. "LeBron James Over 25.5" -> [0.52, 0.55, ...]
        var outcomesMap = {};

        // 1. Collect Consensus
        if (!game.bookmakers) continue;

        game.bookmakers.forEach(function (book) {
            book.markets.forEach(function (market) {
                if (market.key !== marketKey) return;

                market.outcomes.forEach(function (outcome) {
                    // Key must include Player Name, Type (Over/Under), and Point
                    // e.g. "LeBron James Over 25.5"
                    var key = outcome.description + ' ' + outcome.name + ' ' + outcome.point;

                    if (!outcomesMap[key]) outcomesMap[key] = [];
                    outcomesMap[key].push(americanToImplied_(outcome.price));
                });
            });
        });

        // 2. Find Value
        game.bookmakers.forEach(function (book) {
            book.markets.forEach(function (market) {
                if (market.key !== marketKey) return;

                market.outcomes.forEach(function (outcome) {
                    var key = outcome.description + ' ' + outcome.name + ' ' + outcome.point;
                    var probs = outcomesMap[key];

                    if (!probs || probs.length < 3) return; // Need decent consensus for props

                    var consensusProb = median_(probs);
                    var myImpliedProb = americanToImplied_(outcome.price);
                    var edge = consensusProb - myImpliedProb;

                    var profit100 = calculateProfit_(outcome.price, 100);
                    var ev = (consensusProb * profit100) - ((1 - consensusProb) * 100);

                    if (ev > 0) {
                        allPicks.push({
                            league: 'NBA Props',
                            game: game.away_team + ' @ ' + game.home_team,
                            pick: outcome.description + ' ' + outcome.name + ' ' + outcome.point + ' (' + (outcome.price > 0 ? '+' : '') + outcome.price + ')',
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

    allPicks.sort(function (a, b) { return b.ev - a.ev; });
    return allPicks.slice(0, 3);
}
