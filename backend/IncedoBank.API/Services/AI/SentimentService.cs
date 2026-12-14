// Services/AI/SentimentService.cs
// Free sentiment analysis via HuggingFace Inference API

using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace IncedoBank.API.Services.AI;

public interface ISentimentService
{
    Task<SentimentResult> AnalyzeAsync(string text, CancellationToken ct = default);
}

public record SentimentResult(
    string Label,           // positive|negative|neutral
    decimal Score,          // 0.000 to 1.000
    decimal ChurnRisk,      // computed 0.000 to 1.000
    EmotionBreakdown Emotions
);

public record EmotionBreakdown(
    decimal Anger,
    decimal Joy,
    decimal Sadness,
    decimal Fear,
    decimal Surprise,
    decimal Neutral
);

public class SentimentService(IHttpClientFactory httpFactory, IConfiguration config, ILogger<SentimentService> logger) : ISentimentService
{
    // Free HuggingFace models:
    // Sentiment: cardiffnlp/twitter-roberta-base-sentiment-latest
    // Emotion:   j-hartmann/emotion-english-distilroberta-base
    private const string SentimentModel = "cardiffnlp/twitter-roberta-base-sentiment-latest";
    private const string EmotionModel = "j-hartmann/emotion-english-distilroberta-base";
    private const string HfBaseUrl = "https://api-inference.huggingface.co/models/";

    private bool IsHfConfigured
    {
        get
        {
            var key = config["HuggingFace:ApiKey"];
            return !string.IsNullOrWhiteSpace(key)
                && !key.Contains("your-huggingface", StringComparison.OrdinalIgnoreCase);
        }
    }

    public async Task<SentimentResult> AnalyzeAsync(string text, CancellationToken ct = default)
    {
        if (!IsHfConfigured)
        {
            return AnalyzeHeuristicFallback(text);
        }

        var sentiment = await GetSentimentAsync(text, ct);
        var emotions = await GetEmotionsAsync(text, ct);
        if (sentiment is null || emotions is null)
        {
            return AnalyzeHeuristicFallback(text);
        }

        var churnRisk = ComputeChurnRisk(sentiment.Value.label, sentiment.Value.score, emotions);
        return new SentimentResult(sentiment.Value.label, sentiment.Value.score, churnRisk, emotions);
    }

    private static SentimentResult AnalyzeHeuristicFallback(string text)
    {
        var lower = text.ToLowerInvariant();
        string[] negWords = ["angry", "frustrated", "blocked", "charged", "delay", "delayed", "stuck", "worst", "cancel", "close", "unacceptable", "fraud", "failed", "pending", "complaint", "issue", "urgent", "fee"];
        string[] posWords = ["thank", "great", "good", "happy", "smooth", "love", "appreciate", "fast", "awesome"];

        var negHits = negWords.Count(w => lower.Contains(w));
        var posHits = posWords.Count(w => lower.Contains(w));

        if (negHits > posHits)
        {
            var score = Math.Min(0.95m, 0.58m + (negHits * 0.09m));
            var anger = Math.Min(0.85m, 0.25m + (negHits * 0.12m));
            var fear = lower.Contains("fraud") || lower.Contains("blocked") ? 0.30m : 0.10m;
            var sadness = 0.15m;
            var neutral = Math.Max(0.05m, 1m - anger - fear - sadness);
            var emotions = new EmotionBreakdown(anger, 0.02m, sadness, fear, 0.03m, neutral);
            return new SentimentResult("negative", score, ComputeChurnRisk("negative", score, emotions), emotions);
        }

        if (posHits > negHits)
        {
            var score = Math.Min(0.95m, 0.65m + (posHits * 0.08m));
            var emotions = new EmotionBreakdown(0.02m, 0.72m, 0.02m, 0.01m, 0.05m, 0.18m);
            return new SentimentResult("positive", score, 0.02m, emotions);
        }

        var neutralEmotions = new EmotionBreakdown(0.05m, 0.10m, 0.05m, 0.05m, 0.05m, 0.70m);
        return new SentimentResult("neutral", 0.65m, 0.12m, neutralEmotions);
    }

    private async Task<(string label, decimal score)?> GetSentimentAsync(string text, CancellationToken ct)
    {
        try
        {
            var client = CreateClient();
            var payload = JsonSerializer.Serialize(new { inputs = text[..Math.Min(text.Length, 512)] });
            var response = await client.PostAsync(
                $"{HfBaseUrl}{SentimentModel}",
                new StringContent(payload, Encoding.UTF8, "application/json"),
                ct);

            if (!response.IsSuccessStatusCode) return null;

            var json = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(json);

            // HuggingFace returns [[{label, score}, ...]]
            var results = doc.RootElement[0].EnumerateArray()
                .Select(r => (
                    Label: r.GetProperty("label").GetString() ?? "neutral",
                    Score: r.GetProperty("score").GetDecimal()
                ))
                .OrderByDescending(r => r.Score)
                .First();

            var normalizedLabel = results.Label.ToLower() switch
            {
                "positive" or "label_2" => "positive",
                "negative" or "label_0" => "negative",
                _ => "neutral"
            };

            return (normalizedLabel, results.Score);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "HuggingFace sentiment API failed, falling back to heuristic analyzer");
            return null;
        }
    }

    private async Task<EmotionBreakdown?> GetEmotionsAsync(string text, CancellationToken ct)
    {
        try
        {
            var client = CreateClient();
            var payload = JsonSerializer.Serialize(new { inputs = text[..Math.Min(text.Length, 512)] });
            var response = await client.PostAsync(
                $"{HfBaseUrl}{EmotionModel}",
                new StringContent(payload, Encoding.UTF8, "application/json"),
                ct);

            if (!response.IsSuccessStatusCode) return null;

            var json = await response.Content.ReadAsStringAsync(ct);
            var doc = JsonDocument.Parse(json);

            var emotions = doc.RootElement[0].EnumerateArray()
                .ToDictionary(
                    r => r.GetProperty("label").GetString()?.ToLower() ?? "",
                    r => r.GetProperty("score").GetDecimal()
                );

            return new EmotionBreakdown(
                Anger:    emotions.GetValueOrDefault("anger",    0),
                Joy:      emotions.GetValueOrDefault("joy",      0),
                Sadness:  emotions.GetValueOrDefault("sadness",  0),
                Fear:     emotions.GetValueOrDefault("fear",     0),
                Surprise: emotions.GetValueOrDefault("surprise", 0),
                Neutral:  emotions.GetValueOrDefault("neutral",  0)
            );
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "HuggingFace emotion API failed, falling back to heuristic analyzer");
            return null;
        }
    }

    /// <summary>
    /// Rule-based churn risk formula — zero ML cost:
    /// churn_risk = (negative_sentiment_weight × 0.6) + (anger_emotion × 0.3) + (fear_emotion × 0.1)
    /// </summary>
    private static decimal ComputeChurnRisk(string label, decimal sentimentScore, EmotionBreakdown emotions)
    {
        var negativeSentimentWeight = label == "negative" ? sentimentScore : 0m;
        var churnRisk = (negativeSentimentWeight * 0.6m) + (emotions.Anger * 0.3m) + (emotions.Fear * 0.1m);
        return Math.Min(1m, Math.Round(churnRisk, 3));
    }

    private HttpClient CreateClient()
    {
        var client = httpFactory.CreateClient("huggingface");
        var apiKey = config["HuggingFace:ApiKey"];
        if (!string.IsNullOrEmpty(apiKey))
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        return client;
    }
}
