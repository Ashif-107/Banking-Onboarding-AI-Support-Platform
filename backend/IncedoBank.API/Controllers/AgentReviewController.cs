// Controllers/AgentReviewController.cs
// Allows bank agents to review and approve/reject pending KYC submissions & product applications

using IncedoBank.API.Domain;
using IncedoBank.API.Hubs;
using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.Email;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace IncedoBank.API.Controllers;

[ApiController]
[Route("api/agent/reviews")]
[Authorize]
public class AgentReviewController(
    AppDbContext db,
    INotificationPusher pusher,
    IEmailService emailService) : ControllerBase
{
    private string ClerkUserId => User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    // GET /api/agent/reviews — List pending KYC records and product applications for agent decisioning
    [HttpGet]
    public async Task<IActionResult> GetPendingReviews(CancellationToken ct = default)
    {
        var pendingKycs = await db.KycRecords
            .Include(k => k.Customer)
            .ThenInclude(c => c!.Profile)
            .Include(k => k.Documents)
            .Where(k => k.Status == "in_review" || k.Status == "pending")
            .OrderByDescending(k => k.UpdatedAt)
            .Select(k => new
            {
                k.Id,
                k.CustomerId,
                CustomerEmail = k.Customer != null ? k.Customer.Email : "",
                CustomerName = k.Customer != null && k.Customer.Profile != null ? k.Customer.Profile.FullName : null,
                PanNumber = k.Customer != null && k.Customer.Profile != null ? k.Customer.Profile.PanNumber : null,
                k.Status,
                DocumentCount = k.Documents.Count,
                k.UpdatedAt
            })
            .ToListAsync(ct);

        var pendingApps = await db.Applications
            .Include(a => a.Customer)
            .ThenInclude(c => c!.Profile)
            .Include(a => a.Product)
            .Where(a => a.Status == "submitted" || a.Status == "in_review")
            .OrderByDescending(a => a.SubmittedAt ?? a.CreatedAt)
            .Select(a => new
            {
                a.Id,
                ProductName = a.Product != null ? a.Product.Name : "",
                CustomerEmail = a.Customer != null ? a.Customer.Email : "",
                CustomerName = a.Customer != null && a.Customer.Profile != null ? a.Customer.Profile.FullName : null,
                a.Status,
                a.CurrentStage,
                a.AiEligibilityScore,
                a.SlaDeadline,
                a.SubmittedAt
            })
            .ToListAsync(ct);

        return Ok(new { pendingKycs, pendingApps });
    }

    // POST /api/agent/reviews/kyc/{kycRecordId}
    [HttpPost("kyc/{kycRecordId:guid}")]
    public async Task<IActionResult> ReviewKyc(
        Guid kycRecordId,
        [FromBody] AgentDecisionRequest req,
        CancellationToken ct = default)
    {
        var record = await db.KycRecords
            .Include(k => k.Customer)
            .FirstOrDefaultAsync(k => k.Id == kycRecordId, ct);

        if (record is null || record.Customer is null) return NotFound();

        record.Status = req.Approved ? "approved" : "rejected";
        record.VerifiedBy = ClerkUserId;
        record.VerifiedAt = DateTime.UtcNow;
        record.RejectionReason = req.Approved ? null : (req.Reason ?? "Document clarity check did not pass.");
        record.UpdatedAt = DateTime.UtcNow;

        record.Customer.SecurityLevel = req.Approved ? 3 : 1;
        record.Customer.Status = req.Approved ? "active" : "kyc_rejected";
        record.Customer.UpdatedAt = DateTime.UtcNow;

        var notif = new Notification
        {
            CustomerId = record.CustomerId,
            Type = "kyc",
            Title = req.Approved ? "KYC Verification Approved!" : "KYC Verification Action Required",
            Body = req.Approved
                ? "Your KYC documents have been approved by our verification officer. Security Level 3 is now unlocked!"
                : $"Your KYC verification was declined: {record.RejectionReason}. Please re-upload clear documents on /kyc."
        };
        db.Notifications.Add(notif);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "kyc_record",
            EntityId = record.Id,
            ActorId = ClerkUserId,
            ActorRole = "agent",
            Action = req.Approved ? "kyc_approved" : "kyc_rejected",
            NewValues = new Dictionary<string, object> { ["status"] = record.Status }
        });

        await db.SaveChangesAsync(ct);

        await pusher.PushNotificationAsync(record.Customer.ClerkUserId, notif.Title, notif.Body, notif.Type);
        await emailService.SendNotificationEmailAsync(
            record.Customer.Email,
            $"IncedoBank: {notif.Title}",
            $"<h2>{notif.Title}</h2><p>{notif.Body}</p>",
            ct);

        return Ok(new { record.Id, record.Status, record.Customer.SecurityLevel });
    }

    // POST /api/agent/reviews/applications/{applicationId}
    [HttpPost("applications/{applicationId:guid}")]
    public async Task<IActionResult> ReviewApplication(
        Guid applicationId,
        [FromBody] AgentDecisionRequest req,
        CancellationToken ct = default)
    {
        var application = await db.Applications
            .Include(a => a.Product)
            .Include(a => a.Customer)
            .Include(a => a.WorkflowStages)
            .FirstOrDefaultAsync(a => a.Id == applicationId, ct);

        if (application is null || application.Customer is null) return NotFound();

        var approved = req.Approved;
        var productName = application.Product?.Name ?? "Banking Product";

        foreach (var stage in application.WorkflowStages)
        {
            stage.Status = approved ? "completed" : (stage.StageOrder < 3 ? "completed" : "rejected");
            stage.StartedAt ??= DateTime.UtcNow;
            stage.CompletedAt = DateTime.UtcNow;
        }

        application.Status = approved ? "approved" : "rejected";
        application.CurrentStage = approved ? "Approved" : "Rejected";
        application.AssignedTo = ClerkUserId;
        application.UpdatedAt = DateTime.UtcNow;

        if (approved)
        {
            application.ApprovedAt = DateTime.UtcNow;
            application.RejectionReason = null;
        }
        else
        {
            application.RejectedAt = DateTime.UtcNow;
            application.RejectionReason = string.IsNullOrWhiteSpace(req.Reason)
                ? "Application did not meet underwriting policy thresholds."
                : req.Reason;
        }

        var notif = new Notification
        {
            CustomerId = application.CustomerId,
            Type = "application",
            Title = approved ? $"{productName} Approved!" : $"{productName} Application Declined",
            Body = approved
                ? $"Congratulations! Our agent approved your {productName} application. Download your official certificate from your Dashboard."
                : $"Your {productName} application was declined: {application.RejectionReason}"
        };
        db.Notifications.Add(notif);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "application",
            EntityId = application.Id,
            ActorId = ClerkUserId,
            ActorRole = "agent",
            Action = approved ? "agent_application_approved" : "agent_application_rejected",
            NewValues = new Dictionary<string, object> { ["status"] = application.Status }
        });

        await db.SaveChangesAsync(ct);

        await pusher.PushApplicationStatusAsync(application.Customer.ClerkUserId, application.Id.ToString(), application.Status, application.CurrentStage);
        await pusher.PushNotificationAsync(application.Customer.ClerkUserId, notif.Title, notif.Body, notif.Type);
        await emailService.SendNotificationEmailAsync(
            application.Customer.Email,
            $"IncedoBank: {notif.Title}",
            $"<h2>{notif.Title}</h2><p>{notif.Body}</p>",
            ct);

        return Ok(new { application.Id, application.Status, application.CurrentStage });
    }
}

public record AgentDecisionRequest(bool Approved, string? Reason = null);
