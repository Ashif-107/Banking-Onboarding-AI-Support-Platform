// Controllers/TicketsController.cs
// Full AI-powered ticket management, RAG response drafting, sentiment analytics & NBA execution APIs

using IncedoBank.API.Domain;
using IncedoBank.API.Hubs;
using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.AI;
using IncedoBank.API.Services.Email;
using IncedoBank.API.Services.NBA;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace IncedoBank.API.Controllers;

[ApiController]
[Route("api/tickets")]
[Authorize]
public class TicketsController(
    AppDbContext db,
    IGroqService groq,
    ISentimentService sentiment,
    INBAService nba,
    INotificationPusher pusher,
    IEmailService emailService,
    ILogger<TicketsController> logger) : ControllerBase
{
    private string ClerkUserId => User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    // GET /api/tickets — Agent ticket queue with optional status & search filter
    [HttpGet]
    public async Task<IActionResult> GetAll(
        [FromQuery] string? status,
        [FromQuery] string? q,
        [FromQuery] int page = 1,
        CancellationToken ct = default)
    {
        var query = db.Tickets
            .Include(t => t.Customer)
            .ThenInclude(c => c!.Profile)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(status) && status != "all")
            query = query.Where(t => t.Status == status);

        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLower();
            query = query.Where(t =>
                (t.Subject != null && t.Subject.ToLower().Contains(term)) ||
                t.RawText.ToLower().Contains(term) ||
                (t.Customer != null && t.Customer.Email.ToLower().Contains(term)));
        }

        var total = await query.CountAsync(ct);
        var tickets = await query
            .OrderByDescending(t => t.ChurnRisk ?? 0m)
            .ThenByDescending(t => t.CreatedAt)
            .Skip((page - 1) * 20)
            .Take(20)
            .Select(t => new
            {
                t.Id,
                t.Subject,
                t.Channel,
                t.Status,
                t.SentimentLabel,
                t.SentimentScore,
                t.ChurnRisk,
                t.ComplexityScore,
                t.Tags,
                t.AiSummary,
                t.CreatedAt,
                t.ResolvedAt,
                CustomerEmail = t.Customer != null ? t.Customer.Email : null,
                CustomerName = t.Customer != null && t.Customer.Profile != null ? t.Customer.Profile.FullName : null
            })
            .ToListAsync(ct);

        return Ok(new { data = tickets, total, page });
    }

    // GET /api/tickets/my — Customer's own support tickets and replies
    [HttpGet("my")]
    public async Task<IActionResult> GetMine(CancellationToken ct = default)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);
        if (customer is null) return Ok(Array.Empty<object>());

        var tickets = await db.Tickets
            .Where(t => t.CustomerId == customer.Id)
            .Include(t => t.Responses)
            .OrderByDescending(t => t.CreatedAt)
            .Select(t => new
            {
                t.Id,
                t.Subject,
                t.Channel,
                t.Status,
                t.RawText,
                t.SentimentLabel,
                t.CreatedAt,
                t.ResolvedAt,
                Responses = t.Responses
                    .OrderBy(r => r.SentAt)
                    .Select(r => new { r.Id, r.FinalResponse, r.ToneUsed, r.SentAt })
            })
            .ToListAsync(ct);

        return Ok(tickets);
    }

    // GET /api/tickets/analytics — Aggregated cockpit & sentiment metrics
    [HttpGet("analytics")]
    public async Task<IActionResult> GetAnalytics(CancellationToken ct = default)
    {
        var allTickets = await db.Tickets
            .Include(t => t.Customer)
            .ToListAsync(ct);

        var totalTickets = allTickets.Count;
        var openCount = allTickets.Count(t => t.Status == "open");
        var inProgressCount = allTickets.Count(t => t.Status == "in_progress");
        var resolvedCount = allTickets.Count(t => t.Status is "resolved" or "closed");
        var highRiskTickets = allTickets
            .Where(t => (t.ChurnRisk ?? 0m) >= 0.55m && t.Status is not ("resolved" or "closed"))
            .OrderByDescending(t => t.ChurnRisk)
            .Take(5)
            .Select(t => new
            {
                t.Id,
                t.Subject,
                t.ChurnRisk,
                t.SentimentLabel,
                t.Status,
                CustomerEmail = t.Customer?.Email ?? "Unknown"
            })
            .ToList();

        var scoredComplexity = allTickets.Where(t => t.ComplexityScore.HasValue).Select(t => t.ComplexityScore!.Value).ToList();
        var scoredChurn = allTickets.Where(t => t.ChurnRisk.HasValue).Select(t => t.ChurnRisk!.Value).ToList();

        var nbaLogsCount = await db.NbaActionLogs.CountAsync(ct);
        var totalResponses = await db.TicketResponses.CountAsync(ct);
        var editedResponses = await db.TicketResponses.CountAsync(r => r.WasEdited, ct);

        var sentimentBreakdown = new
        {
            positive = allTickets.Count(t => t.SentimentLabel == "positive"),
            neutral = allTickets.Count(t => t.SentimentLabel == "neutral" || t.SentimentLabel == null),
            negative = allTickets.Count(t => t.SentimentLabel is "negative" or "frustrated" or "angry")
        };

        var nbaAdoptionRate = totalTickets > 0
            ? Math.Min(100, Math.Round((decimal)nbaLogsCount / totalTickets * 100, 1))
            : 0m;

        return Ok(new
        {
            totalTickets,
            openCount,
            inProgressCount,
            resolvedCount,
            highChurnCount = highRiskTickets.Count,
            avgComplexity = scoredComplexity.Count > 0 ? Math.Round(scoredComplexity.Average(), 1) : 0,
            avgChurnRisk = scoredChurn.Count > 0 ? Math.Round(scoredChurn.Average(), 3) : 0,
            sentimentBreakdown,
            highRiskTickets,
            nbaLogsCount,
            nbaAdoptionRate,
            totalResponses,
            editedResponses
        });
    }

    // GET /api/tickets/{id} — Full ticket detail DTO (no circular references)
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct = default)
    {
        var ticket = await db.Tickets
            .Include(t => t.Customer)
            .ThenInclude(c => c!.Profile)
            .Include(t => t.Customer)
            .ThenInclude(c => c!.KycRecord)
            .Include(t => t.Responses)
            .FirstOrDefaultAsync(t => t.Id == id, ct);

        if (ticket is null) return NotFound();

        // Backfill sentiment & churn risk for legacy tickets created before Phase 3 backend restart
        if (ticket.EmotionBreakdown is null || ticket.ChurnRisk is null)
        {
            var analyzed = await sentiment.AnalyzeAsync($"{ticket.Subject}. {ticket.RawText}", ct);
            ticket.SentimentLabel = analyzed.Label;
            ticket.SentimentScore = analyzed.Score;
            ticket.ChurnRisk = analyzed.ChurnRisk;
            ticket.EmotionBreakdown = new Dictionary<string, decimal>
            {
                ["anger"] = analyzed.Emotions.Anger,
                ["joy"] = analyzed.Emotions.Joy,
                ["sadness"] = analyzed.Emotions.Sadness,
                ["fear"] = analyzed.Emotions.Fear,
                ["surprise"] = analyzed.Emotions.Surprise,
                ["neutral"] = analyzed.Emotions.Neutral
            };
            await db.SaveChangesAsync(ct);
        }

        var nbaLogs = await db.NbaActionLogs
            .Where(l => l.TicketId == id)
            .OrderByDescending(l => l.CreatedAt)
            .Select(l => new
            {
                l.Id,
                l.ActionType,
                l.PredictionScore,
                l.Outcome,
                l.CreatedAt
            })
            .ToListAsync(ct);

        return Ok(new
        {
            ticket.Id,
            ticket.Subject,
            ticket.Channel,
            ticket.Status,
            ticket.RawText,
            ticket.AiSummary,
            ticket.Tags,
            ticket.Language,
            ticket.SentimentLabel,
            ticket.SentimentScore,
            ticket.ChurnRisk,
            ticket.ComplexityScore,
            ticket.EmotionBreakdown,
            ticket.CreatedAt,
            ticket.UpdatedAt,
            ticket.ResolvedAt,
            Customer = ticket.Customer is not null ? new
            {
                ticket.Customer.Id,
                ticket.Customer.Email,
                ticket.Customer.Phone,
                ticket.Customer.SecurityLevel,
                FullName = ticket.Customer.Profile?.FullName,
                Occupation = ticket.Customer.Profile?.Occupation,
                KycStatus = ticket.Customer.KycRecord?.Status ?? "not_started"
            } : null,
            Responses = ticket.Responses
                .OrderBy(r => r.SentAt)
                .Select(r => new
                {
                    r.Id,
                    r.AgentId,
                    r.AiDraft,
                    r.FinalResponse,
                    r.ToneUsed,
                    r.WasEdited,
                    r.SentAt
                }),
            NbaLogs = nbaLogs
        });
    }

    // POST /api/tickets — Create ticket & run sentiment analysis safely within request scope
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateTicketRequest req, CancellationToken ct = default)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);

        var ticket = new Ticket
        {
            CustomerId = customer?.Id,
            Channel = req.Channel,
            Subject = req.Subject,
            RawText = req.RawText,
            Status = "open"
        };

        try
        {
            var result = await sentiment.AnalyzeAsync($"{req.Subject}. {req.RawText}", ct);
            ticket.SentimentLabel = result.Label;
            ticket.SentimentScore = result.Score;
            ticket.ChurnRisk = result.ChurnRisk;
            ticket.EmotionBreakdown = new Dictionary<string, decimal>
            {
                ["anger"] = result.Emotions.Anger,
                ["joy"] = result.Emotions.Joy,
                ["sadness"] = result.Emotions.Sadness,
                ["fear"] = result.Emotions.Fear,
                ["surprise"] = result.Emotions.Surprise,
                ["neutral"] = result.Emotions.Neutral
            };
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Sentiment analysis skipped during ticket creation");
        }

        db.Tickets.Add(ticket);
        await db.SaveChangesAsync(ct);

        await pusher.PushTicketUpdateAsync(ClerkUserId, ticket.Id.ToString(), ticket.Status);

        return CreatedAtAction(nameof(GetById), new { id = ticket.Id }, new
        {
            ticket.Id,
            ticket.Status,
            ticket.SentimentLabel,
            ticket.ChurnRisk
        });
    }

    // POST /api/tickets/{id}/summarize — Summarize ticket & extract tags + complexity via Groq
    [HttpPost("{id:guid}/summarize")]
    public async Task<IActionResult> Summarize(Guid id, CancellationToken ct = default)
    {
        var ticket = await db.Tickets.FindAsync([id], ct);
        if (ticket is null) return NotFound();

        var result = await groq.SummarizeTicketAsync($"{ticket.Subject}: {ticket.RawText}", ct);

        ticket.AiSummary = result.Summary;
        ticket.Tags = result.Tags;
        ticket.ComplexityScore = result.ComplexityScore;
        ticket.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        return Ok(result);
    }

    // GET /api/tickets/{id}/responses/suggest — Policy-grounded 3-tone response generation
    [HttpGet("{id:guid}/responses/suggest")]
    public async Task<IActionResult> SuggestResponses(Guid id, CancellationToken ct = default)
    {
        var ticket = await db.Tickets.FindAsync([id], ct);
        if (ticket is null) return NotFound();

        await EnsureDefaultPolicyChunksAsync(ct);

        var searchTerms = (ticket.Tags is { Length: > 0 } ? ticket.Tags : ["kyc", "card", "loan", "fee"])
            .Select(t => t.ToLowerInvariant())
            .ToArray();

        var allPolicies = await db.PolicyChunks.ToListAsync(ct);
        var matchedPolicies = allPolicies
            .Where(p => searchTerms.Any(term =>
                p.ChunkText.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                (p.Section != null && p.Section.Contains(term, StringComparison.OrdinalIgnoreCase))))
            .Take(3)
            .ToList();

        if (matchedPolicies.Count == 0)
            matchedPolicies = allPolicies.Take(2).ToList();

        var policyTexts = matchedPolicies.Select(p => $"[{p.DocumentName} - {p.Section}] {p.ChunkText}").ToList();
        var drafts = await groq.GenerateResponsesAsync(ticket.RawText, ticket.AiSummary, policyTexts, ct);

        return Ok(new
        {
            drafts.FormalDraft,
            drafts.EmpatheticDraft,
            drafts.ConciseDraft,
            PolicyCitations = matchedPolicies.Select(p => new { p.DocumentName, p.Section })
        });
    }

    // POST /api/tickets/{id}/responses — Agent sends response + notifies customer
    [HttpPost("{id:guid}/responses")]
    public async Task<IActionResult> SendResponse(Guid id, [FromBody] SendResponseRequest req, CancellationToken ct = default)
    {
        var ticket = await db.Tickets
            .Include(t => t.Customer)
            .FirstOrDefaultAsync(t => t.Id == id, ct);

        if (ticket is null) return NotFound();

        var response = new TicketResponse
        {
            TicketId = id,
            AgentId = ClerkUserId,
            AiDraft = req.AiDraft,
            FinalResponse = req.FinalResponse,
            ToneUsed = req.Tone,
            WasEdited = req.AiDraft != null && req.AiDraft.Trim() != req.FinalResponse.Trim()
        };

        db.TicketResponses.Add(response);
        if (ticket.Status == "open") ticket.Status = "in_progress";
        ticket.AssignedAgentId = ClerkUserId;
        ticket.UpdatedAt = DateTime.UtcNow;

        if (ticket.Customer is not null)
        {
            var notif = new Notification
            {
                CustomerId = ticket.Customer.Id,
                Type = "application",
                Title = $"Support Reply: {ticket.Subject ?? "Your Ticket"}",
                Body = req.FinalResponse.Length > 140 ? req.FinalResponse[..140] + "..." : req.FinalResponse
            };
            db.Notifications.Add(notif);
            await db.SaveChangesAsync(ct);

            await pusher.PushNotificationAsync(ticket.Customer.ClerkUserId, notif.Title, notif.Body, notif.Type);
            await emailService.SendNotificationEmailAsync(
                ticket.Customer.Email,
                $"IncedoBank Support Update: {ticket.Subject}",
                $"<p>{req.FinalResponse}</p>",
                ct);
        }
        else
        {
            await db.SaveChangesAsync(ct);
        }

        return Ok(new { response.Id, ticket.Status });
    }

    // PATCH /api/tickets/{id}/status — Update ticket status (e.g. resolved / closed)
    [HttpPatch("{id:guid}/status")]
    public async Task<IActionResult> UpdateStatus(Guid id, [FromBody] UpdateTicketStatusRequest req, CancellationToken ct = default)
    {
        var ticket = await db.Tickets
            .Include(t => t.Customer)
            .FirstOrDefaultAsync(t => t.Id == id, ct);

        if (ticket is null) return NotFound();

        ticket.Status = req.Status;
        ticket.UpdatedAt = DateTime.UtcNow;
        if (req.Status is "resolved" or "closed")
            ticket.ResolvedAt = DateTime.UtcNow;

        if (ticket.Customer is not null && req.Status == "resolved")
        {
            var notif = new Notification
            {
                CustomerId = ticket.Customer.Id,
                Type = "application",
                Title = $"Ticket Resolved: {ticket.Subject ?? "Support Request"}",
                Body = "Your support ticket has been marked as resolved by our banking specialist."
            };
            db.Notifications.Add(notif);
            await db.SaveChangesAsync(ct);
            await pusher.PushNotificationAsync(ticket.Customer.ClerkUserId, notif.Title, notif.Body, notif.Type);
        }
        else
        {
            await db.SaveChangesAsync(ct);
        }

        await pusher.PushTicketUpdateAsync(ClerkUserId, ticket.Id.ToString(), ticket.Status);
        return Ok(new { ticket.Id, ticket.Status, ticket.ResolvedAt });
    }

    // GET /api/tickets/{id}/nba — Compute ranked Next-Best Actions
    [HttpGet("{id:guid}/nba")]
    public async Task<IActionResult> GetNBA(Guid id, CancellationToken ct = default)
    {
        var ticket = await db.Tickets
            .Include(t => t.Customer)
            .FirstOrDefaultAsync(t => t.Id == id, ct);

        if (ticket is null) return NotFound();

        var customerContext = ticket.Customer ?? new Customer { SecurityLevel = 2 };
        var actions = await nba.GetActionsAsync(ticket, customerContext, ct);
        return Ok(new { actions });
    }

    // POST /api/tickets/{id}/nba/log — One-click execute & log a Next-Best Action
    [HttpPost("{id:guid}/nba/log")]
    public async Task<IActionResult> LogNBAAction(Guid id, [FromBody] LogNBAActionRequest req, CancellationToken ct = default)
    {
        var ticket = await db.Tickets
            .Include(t => t.Customer)
            .FirstOrDefaultAsync(t => t.Id == id, ct);

        if (ticket is null) return NotFound();

        var log = new NbaActionLog
        {
            TicketId = id,
            CustomerId = ticket.CustomerId,
            AgentId = ClerkUserId,
            ActionType = req.ActionType,
            ActionData = req.ActionData,
            PredictionScore = req.PredictionScore,
            Outcome = "executed"
        };
        db.NbaActionLogs.Add(log);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "ticket",
            EntityId = id,
            ActorId = ClerkUserId,
            ActorRole = "agent",
            Action = $"nba_{req.ActionType}",
            NewValues = new Dictionary<string, object> { ["actionType"] = req.ActionType }
        });

        if (ticket.Customer is not null)
        {
            var actionTitle = req.ActionType switch
            {
                "waive_fee" => "One-Time Fee Waiver Approved",
                "schedule_call" => "Specialist Callback Scheduled",
                "retention_offer" => "Personalized Retention Offer Unlocked",
                "escalate" => "Ticket Escalated to Senior Specialist",
                "self_service_link" => "KYC Self-Service Guide Shared",
                _ => "Support Action Executed"
            };

            var notif = new Notification
            {
                CustomerId = ticket.Customer.Id,
                Type = "offer",
                Title = actionTitle,
                Body = $"Our support specialist executed '{actionTitle}' on your ticket ({ticket.Subject ?? "Support Request"})."
            };
            db.Notifications.Add(notif);
            await db.SaveChangesAsync(ct);

            await pusher.PushNotificationAsync(ticket.Customer.ClerkUserId, notif.Title, notif.Body, notif.Type);
        }
        else
        {
            await db.SaveChangesAsync(ct);
        }

        return Ok(new { log.Id, log.ActionType, log.Outcome, log.CreatedAt });
    }

    private async Task EnsureDefaultPolicyChunksAsync(CancellationToken ct)
    {
        if (await db.PolicyChunks.AnyAsync(ct)) return;

        var defaults = new List<PolicyChunk>
        {
            new()
            {
                DocumentName = "KYC_Verification_Policy_2026.pdf",
                Section = "KYC SLA & Document Re-upload",
                ChunkText = "Standard KYC verification completes within 24 business hours. Customers whose PAN or Aadhaar OCR confidence is low may re-upload a glare-free photo on /kyc without opening a new application."
            },
            new()
            {
                DocumentName = "Fee_Waiver_Guidelines.pdf",
                Section = "One-Time Goodwill Fee Waiver",
                ChunkText = "Support agents are authorized to grant a one-time processing or late-fee waiver up to ₹500 for customers in good standing experiencing verified service delays."
            },
            new()
            {
                DocumentName = "Cards_And_Loans_Policy.pdf",
                Section = "Credit Card & Loan Processing",
                ChunkText = "Credit Card applications carry a 72-hour SLA and Personal Loans carry a 48-hour SLA. Customers can check eligibility with zero hard bureau impact using the AI Pre-Screener."
            },
            new()
            {
                DocumentName = "Fraud_And_Dispute_SOP.pdf",
                Section = "Account Security & Escalation",
                ChunkText = "Any suspected unauthorized charge, blocked card, or high-churn complaint must be escalated immediately to a Senior Fraud & Retention Specialist with a 30-minute callback SLA."
            }
        };

        db.PolicyChunks.AddRange(defaults);
        await db.SaveChangesAsync(ct);
    }
}

public record CreateTicketRequest(string RawText, string Subject, string Channel = "web");
public record SendResponseRequest(string FinalResponse, string Tone, string? AiDraft = null);
public record UpdateTicketStatusRequest(string Status);
public record LogNBAActionRequest(
    string ActionType,
    Dictionary<string, object>? ActionData = null,
    decimal? PredictionScore = null
);
