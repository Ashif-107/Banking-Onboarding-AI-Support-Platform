// Services/AI/GroqService.cs
// Free AI via Groq API — Llama 3.3 70B

using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace IncedoBank.API.Services.AI;

public interface IGroqService
{
    Task<TicketSummaryResult> SummarizeTicketAsync(string ticketText, CancellationToken ct = default);
    Task<SuggestedResponsesResult> GenerateResponsesAsync(string ticketText, string? summary, List<string> policyChunks, CancellationToken ct = default);
    Task<EligibilityResult> ScreenEligibilityAsync(string productName, object profileData, object eligibilityRules, CancellationToken ct = default);
}

public record TicketSummaryResult(
    string Summary,
    string IssueType,
    string Urgency,
    string[] Tags,
    int ComplexityScore,
    string SentimentHint
);

public record SuggestedResponsesResult(
    string FormalDraft,
    string EmpatheticDraft,
    string ConciseDraft
);

public record EligibilityResult(
    int Score,
    string Recommendation,
    string[] Reasons
);

public class GroqService(IHttpClientFactory httpFactory, IConfiguration config, ILogger<GroqService> logger) : IGroqService
{
    private const string BaseUrl = "https://api.groq.com/openai/v1/chat/completions";
    private const string Model = "llama-3.3-70b-versatile";

    private bool IsGroqConfigured
    {
        get
        {
            var apiKey = config["Groq:ApiKey"];
            return !string.IsNullOrWhiteSpace(apiKey)
                && !apiKey.Contains("your-groq-api-key", StringComparison.OrdinalIgnoreCase);
        }
    }

    private HttpClient CreateClient()
    {
        var client = httpFactory.CreateClient("groq");
        var apiKey = config["Groq:ApiKey"] ?? throw new InvalidOperationException("Groq:ApiKey not configured");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        return client;
    }

    public async Task<TicketSummaryResult> SummarizeTicketAsync(string ticketText, CancellationToken ct = default)
    {
        if (!IsGroqConfigured)
        {
            return SummarizeFallback(ticketText);
        }

        const string systemPrompt = """
            You are a banking support ticket summarizer. Analyze the ticket and return ONLY valid JSON with these fields:
            {
              "summary": "2-3 sentence summary of the customer's issue",
              "issue_type": "one of: account_issue|payment|kyc|loan|card|general",
              "urgency": "one of: low|medium|high|critical",
              "tags": ["array", "of", "relevant", "tags"],
              "complexity_score": 1-10,
              "sentiment_hint": "one of: positive|neutral|frustrated|angry"
            }
            Be concise and accurate. No explanations, only JSON.
            """;

        try
        {
            var result = await CallGroqAsync(systemPrompt, ticketText, ct);
            var json = JsonDocument.Parse(result).RootElement;
            return new TicketSummaryResult(
                json.GetProperty("summary").GetString() ?? "",
                json.GetProperty("issue_type").GetString() ?? "general",
                json.GetProperty("urgency").GetString() ?? "medium",
                json.GetProperty("tags").EnumerateArray().Select(t => t.GetString() ?? "").ToArray(),
                json.GetProperty("complexity_score").GetInt32(),
                json.GetProperty("sentiment_hint").GetString() ?? "neutral"
            );
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Groq summarization failed; using deterministic summary fallback");
            return SummarizeFallback(ticketText);
        }
    }

    public async Task<SuggestedResponsesResult> GenerateResponsesAsync(
        string ticketText, string? summary, List<string> policyChunks, CancellationToken ct = default)
    {
        if (!IsGroqConfigured)
        {
            return GenerateResponsesFallback(ticketText, summary, policyChunks);
        }

        var context = policyChunks.Count > 0
            ? $"\n\nRelevant policy context:\n{string.Join("\n---\n", policyChunks)}"
            : "";

        var systemPrompt = $$"""
            You are an expert banking support agent. Generate 3 response drafts for the customer's issue.
            Return ONLY valid JSON:{{context}}
            {
              "formal": "Professional, formal tone response (2-3 paragraphs)",
              "empathetic": "Warm, understanding tone response acknowledging the customer's frustration",
              "concise": "Brief, direct response in 2-3 sentences"
            }
            All responses must be accurate, compliant with banking regulations, and not disclose internal policies.
            """;

        var userMessage = $"Ticket: {ticketText}\n\nSummary: {summary ?? "N/A"}";

        try
        {
            var result = await CallGroqAsync(systemPrompt, userMessage, ct);
            var json = JsonDocument.Parse(result).RootElement;
            return new SuggestedResponsesResult(
                json.GetProperty("formal").GetString() ?? "",
                json.GetProperty("empathetic").GetString() ?? "",
                json.GetProperty("concise").GetString() ?? ""
            );
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Groq response generation failed; using policy-grounded fallback drafts");
            return GenerateResponsesFallback(ticketText, summary, policyChunks);
        }
    }

    private static TicketSummaryResult SummarizeFallback(string ticketText)
    {
        var lower = ticketText.ToLowerInvariant();
        var tags = new List<string>();
        var issueType = "general";

        if (lower.Contains("kyc") || lower.Contains("aadhaar") || lower.Contains("pan") || lower.Contains("document"))
        {
            issueType = "kyc";
            tags.Add("kyc");
        }
        if (lower.Contains("card") || lower.Contains("credit") || lower.Contains("debit"))
        {
            if (issueType == "general") issueType = "card";
            tags.Add("card");
        }
        if (lower.Contains("loan") || lower.Contains("emi") || lower.Contains("interest"))
        {
            if (issueType == "general") issueType = "loan";
            tags.Add("loan");
        }
        if (lower.Contains("fee") || lower.Contains("charge") || lower.Contains("payment") || lower.Contains("transfer"))
        {
            if (issueType == "general") issueType = "payment";
            tags.Add("payment");
        }
        if (lower.Contains("account") || lower.Contains("savings") || lower.Contains("deposit"))
        {
            if (issueType == "general") issueType = "account_issue";
            tags.Add("account");
        }
        if (tags.Count == 0) tags.Add("general");

        var isUrgent = lower.Contains("urgent") || lower.Contains("immediately") || lower.Contains("blocked") || lower.Contains("fraud");
        var isNegative = lower.Contains("angry") || lower.Contains("frustrated") || lower.Contains("worst") || lower.Contains("unacceptable") || lower.Contains("delay");
        var urgency = isUrgent ? "high" : isNegative ? "medium" : "low";
        var complexity = Math.Clamp(3 + tags.Count + (isUrgent ? 3 : 0) + (ticketText.Length > 250 ? 2 : 0), 1, 10);
        var sentimentHint = isUrgent ? "angry" : isNegative ? "frustrated" : "neutral";

        var preview = ticketText.Length > 180 ? ticketText[..180].Trim() + "..." : ticketText.Trim();
        var summary = $"Customer raised a {issueType.Replace('_', ' ')} inquiry ({urgency} urgency): {preview}";

        return new TicketSummaryResult(summary, issueType, urgency, tags.ToArray(), complexity, sentimentHint);
    }

    private static SuggestedResponsesResult GenerateResponsesFallback(
        string ticketText, string? summary, List<string> policyChunks)
    {
        var policyNote = policyChunks.Count > 0
            ? $" Per our banking policy guidelines ({policyChunks[0][..Math.Min(policyChunks[0].Length, 120)]}...), we are reviewing your case on priority."
            : "";

        var formal =
            $"Dear Valued Customer,\n\nThank you for contacting IncedoBank Support regarding your concern. " +
            $"We have reviewed the details ({summary ?? "your recent request"}) and logged it for immediate attention.{policyNote}\n\n" +
            $"Our specialist team will update your application/account status shortly. Please let us know if you have any additional reference documents to share.\n\nSincerely,\nIncedoBank Support Team";

        var empathetic =
            $"Hello,\n\nI completely understand how frustrating this delay must feel, and I sincerely apologize for the inconvenience caused. " +
            $"I have personally reviewed your issue and am prioritizing it right now.{policyNote}\n\n" +
            $"You do not need to resubmit anything unless requested—we will keep you updated every step of the way.";

        var concise =
            $"Hi! We've reviewed your request and are resolving it on priority.{policyNote} We'll notify you here and via email as soon as the update is complete.";

        return new SuggestedResponsesResult(formal, empathetic, concise);
    }

    public async Task<EligibilityResult> ScreenEligibilityAsync(
        string productName, object profileData, object eligibilityRules, CancellationToken ct = default)
    {
        if (!IsGroqConfigured)
        {
            return EvaluateEligibilityFallback(productName, profileData, eligibilityRules);
        }

        const string systemPrompt = """
            You are a banking eligibility pre-screener. Assess customer eligibility and return ONLY valid JSON:
            {
              "score": 0-100,
              "recommendation": "one of: highly_eligible|eligible|borderline|not_eligible",
              "reasons": ["array", "of", "3-5", "specific", "reasons"]
            }
            Be objective and accurate based on the provided profile data and eligibility rules.
            """;

        var userMessage = $"""
            Product: {productName}
            Customer Profile: {JsonSerializer.Serialize(profileData)}
            Eligibility Rules: {JsonSerializer.Serialize(eligibilityRules)}
            """;

        try
        {
            var result = await CallGroqAsync(systemPrompt, userMessage, ct);
            var json = JsonDocument.Parse(result).RootElement;
            return new EligibilityResult(
                json.GetProperty("score").GetInt32(),
                json.GetProperty("recommendation").GetString() ?? "borderline",
                json.GetProperty("reasons").EnumerateArray().Select(r => r.GetString() ?? "").ToArray()
            );
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Groq eligibility call failed; falling back to rule evaluation");
            return EvaluateEligibilityFallback(productName, profileData, eligibilityRules);
        }
    }

    private static EligibilityResult EvaluateEligibilityFallback(
        string productName, object profileData, object eligibilityRules)
    {
        var profileJson = JsonDocument.Parse(JsonSerializer.Serialize(profileData)).RootElement;
        var rulesJson = JsonDocument.Parse(JsonSerializer.Serialize(eligibilityRules)).RootElement;

        // Check both top-level profile and nested submittedForm
        var formJson = profileJson.TryGetProperty("submittedForm", out var sf) && sf.ValueKind == JsonValueKind.Object
            ? sf
            : profileJson;

        int score = 74;
        var reasons = new List<string> { $"Evaluated profile & product criteria for {productName}." };

        long monthlyIncome = 0;
        if (TryGetLong(formJson, "monthly_income", out var miVal))
            monthlyIncome = miVal;
        else if (TryGetLong(profileJson, "monthly_income", out var miTop))
            monthlyIncome = miTop;
        else if (TryGetLong(profileJson, "annualIncome", out var aiVal))
            monthlyIncome = aiVal / 12;

        if (rulesJson.TryGetProperty("min_income", out var minIncEl) && minIncEl.TryGetInt64(out var minInc))
        {
            if (monthlyIncome >= minInc * 2)
            {
                score += 18;
                reasons.Add($"Strong monthly income (₹{monthlyIncome:N0}) comfortably exceeds the ₹{minInc:N0} requirement.");
            }
            else if (monthlyIncome >= minInc)
            {
                score += 12;
                reasons.Add($"Monthly income (₹{monthlyIncome:N0}) meets the ₹{minInc:N0} minimum requirement.");
            }
            else if (monthlyIncome > 0)
            {
                score -= 28;
                reasons.Add($"Monthly income (₹{monthlyIncome:N0}) is below the recommended ₹{minInc:N0} threshold.");
            }
            else
            {
                score -= 8;
                reasons.Add($"Minimum monthly income requirement is ₹{minInc:N0}; enter your monthly income to verify eligibility.");
            }
        }
        else
        {
            score += 8;
            reasons.Add("No strict minimum income threshold applies for this deposit/account product.");
        }

        // Product-specific form heuristics
        if (TryGetLong(formJson, "initial_deposit", out var initDep))
        {
            if (initDep >= 10000) { score += 6; reasons.Add($"Healthy opening deposit of ₹{initDep:N0} boosts onboarding score."); }
            else { reasons.Add($"Opening deposit of ₹{initDep:N0} meets the ₹500 minimum."); }
        }
        if (TryGetLong(formJson, "deposit_amount", out var fdAmt))
        {
            if (fdAmt >= 25000) { score += 8; reasons.Add($"Fixed deposit of ₹{fdAmt:N0} qualifies for priority 7.5% p.a. booking."); }
            else { reasons.Add($"Deposit amount of ₹{fdAmt:N0} meets the ₹1,000 minimum."); }
        }
        if (TryGetLong(formJson, "loan_amount", out var loanAmt) && monthlyIncome > 0)
        {
            var ratio = (double)loanAmt / (monthlyIncome * 12);
            if (ratio <= 3.0) { score += 5; reasons.Add("Requested loan amount is well within a healthy debt-to-income ratio."); }
            else { score -= 12; reasons.Add("Requested loan amount is high relative to declared annual income."); }
        }

        bool kycVerified = profileJson.TryGetProperty("kyc_verified", out var kv) && kv.ValueKind == JsonValueKind.True;
        if (kycVerified)
        {
            score += 8;
            reasons.Add("KYC identity verification is on file (Level 2+ clearance).");
        }
        else
        {
            reasons.Add("Complete KYC document upload to unlock instant approval.");
        }

        score = Math.Clamp(score, 15, 98);
        var rec = score >= 85 ? "highly_eligible" : score >= 65 ? "eligible" : score >= 45 ? "borderline" : "not_eligible";
        return new EligibilityResult(score, rec, reasons.ToArray());
    }

    private static bool TryGetLong(JsonElement obj, string propName, out long value)
    {
        value = 0;
        if (obj.ValueKind != JsonValueKind.Object || !obj.TryGetProperty(propName, out var el))
            return false;
        if (el.ValueKind == JsonValueKind.Number && el.TryGetInt64(out value))
            return true;
        if (el.ValueKind == JsonValueKind.String && long.TryParse(el.GetString(), out value))
            return true;
        return false;
    }

    private async Task<string> CallGroqAsync(string systemPrompt, string userMessage, CancellationToken ct)
    {
        var client = CreateClient();

        var requestBody = new
        {
            model = Model,
            messages = new[]
            {
                new { role = "system", content = systemPrompt },
                new { role = "user",   content = userMessage }
            },
            response_format = new { type = "json_object" },
            temperature = 0.3,
            max_tokens = 1024
        };

        var json = JsonSerializer.Serialize(requestBody);
        var content = new StringContent(json, Encoding.UTF8, "application/json");

        var response = await client.PostAsync(BaseUrl, content, ct);
        response.EnsureSuccessStatusCode();

        var responseJson = await response.Content.ReadAsStringAsync(ct);
        var doc = JsonDocument.Parse(responseJson);

        return doc.RootElement
            .GetProperty("choices")[0]
            .GetProperty("message")
            .GetProperty("content")
            .GetString() ?? "{}";
    }
}
