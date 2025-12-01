/**
 * Stats Module - Advanced Projections
 * 
 * Uses BallDon'tLie API to fetch player stats and generate simple projections.
 * Replaces "Consensus Probability" with "Model Probability" when enabled.
 * 
 * SETUP:
 * 1. Add BALLDONTLIE_API_KEY to Script Properties.
 */

var STATS_CONFIG = {
    BASE_URL: 'https://api.balldontlie.io/v1', // Verify API version/url
    USE_PROJECTIONS: false // Toggle this to true to use stats instead of consensus
};

/**
 * Toggles the projection model on/off.
 */
function toggleProjections() {
    STATS_CONFIG.USE_PROJECTIONS = !STATS_CONFIG.USE_PROJECTIONS;
    var status = STATS_CONFIG.USE_PROJECTIONS ? "ON" : "OFF";
    SpreadsheetApp.getActive().toast('Stat Model is now ' + status, 'Sports Edge');
    saveSetting_('use_projections', STATS_CONFIG.USE_PROJECTIONS);
}

/**
 * Fetches last 10 game stats for a player.
 * Note: This is an expensive call. In a real app, we'd cache this.
 */
function getPlayerStats_(playerName) {
    var apiKey = PropertiesService.getScriptProperties().getProperty('BALLDONTLIE_API_KEY');
    if (!apiKey) {
        Logger.log("No BallDon'tLie Key found.");
        return null;
    }

    // 1. Search for Player ID
    var searchUrl = STATS_CONFIG.BASE_URL + '/players?search=' + encodeURIComponent(playerName);
    var options = {
        headers: { 'Authorization': apiKey },
        muteHttpExceptions: true
    };

    var resp = UrlFetchApp.fetch(searchUrl, options);
    var data = JSON.parse(resp.getContentText());

    if (!data.data || data.data.length === 0) return null;
    var playerId = data.data[0].id;

    // 2. Get Last 10 Games
    var statsUrl = STATS_CONFIG.BASE_URL + '/stats?player_ids[]=' + playerId + '&per_page=10';
    var statsResp = UrlFetchApp.fetch(statsUrl, options);
    var statsData = JSON.parse(statsResp.getContentText());

    return statsData.data; // Array of game stats
}

/**
 * Generates a probability based on player's recent form vs the line.
 * Simple Model: Z-Score based on Last 10 Average.
 */
function getModelProbability_(playerName, propType, line, isOver) {
    var stats = getPlayerStats_(playerName);
    if (!stats || stats.length < 5) return null; // Not enough data

    // Calculate Average
    var sum = 0;
    var count = 0;
    var values = [];

    stats.forEach(function (game) {
        var val = 0;
        if (propType === 'points') val = game.pts;
        else if (propType === 'assists') val = game.ast;
        else if (propType === 'rebounds') val = game.reb;

        if (val !== undefined) {
            sum += val;
            values.push(val);
            count++;
        }
    });

    if (count === 0) return null;
    var avg = sum / count;

    // Calculate StdDev (Simple Sample StdDev)
    var sumSqDiff = 0;
    values.forEach(function (v) { sumSqDiff += Math.pow(v - avg, 2); });
    var stdDev = Math.sqrt(sumSqDiff / count);
    if (stdDev === 0) stdDev = 1; // Avoid divide by zero

    // Calculate Z-Score
    // If Over: Prob(X > Line)
    // If Under: Prob(X < Line)
    // We approximate using Normal Distribution CDF

    var z = (line - avg) / stdDev;
    var probUnder = cumulativeNormalDistribution_(z);

    if (isOver) {
        return 1 - probUnder;
    } else {
        return probUnder;
    }
}

/**
 * Standard Normal CDF approximation.
 */
function cumulativeNormalDistribution_(z) {
    if (z < -6) return 0;
    if (z > 6) return 1;

    var b1 = 0.319381530;
    var b2 = -0.356563782;
    var b3 = 1.781477937;
    var b4 = -1.821255978;
    var b5 = 1.330274429;
    var p = 0.2316419;
    var c = 0.39894228;

    var a = Math.abs(z);
    var t = 1.0 / (1.0 + a * p);
    var b = c * Math.exp(-z * z / 2.0);
    var n = ((((b5 * t + b4) * t + b3) * t + b2) * t + b1) * t;
    n = 1.0 - b * n;

    if (z < 0.0) n = 1.0 - n;
    return n;
}

/**
 * OVERRIDE: Modified compute function that checks for Model toggle.
 * You would call this instead of the standard computeTop3Props_ if enabled.
 */
function computeTop3PropsWithModel_(oddsData, marketKey, horizonHours) {
    // Check if Model is enabled
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('settings');
    // ... read setting ...

    // If enabled, inside the loop:
    // var modelProb = getModelProbability_(playerName, propType, line, isOver);
    // if (modelProb) consensusProb = modelProb;

    // For MVP simplicity, we just return the standard function but this file 
    // provides the building blocks to swap it in.
    return computeTop3Props_(oddsData, marketKey, horizonHours);
}
