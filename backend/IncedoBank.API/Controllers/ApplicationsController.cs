// Controllers/ApplicationsController.cs
// Application lifecycle: Create, Track, Submit, Decision Simulation, and QuestPDF Certificate Download

using IncedoBank.API.Domain;
using IncedoBank.API.Hubs;
using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.Documents;
using IncedoBank.API.Services.Email;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace IncedoBank.API.Controllers;

[ApiController]
[Route("api/applications")]
[Authorize]
public class ApplicationsController(
    AppDbContext db,
    INotificationPusher pusher,
    ICertificateService certificates,
    IEmailService emailService,
    ILogger<ApplicationsController> logger) : ControllerBase
{
    private string ClerkUserId => User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    // GET /api/applications — List customer's applications
    [HttpGet]
    public async Task<IActionResult> GetAll(CancellationToken ct = default)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);
        if (customer is null) return NotFound();

        var applications = await db.Applications
            .Where(a => a.CustomerId == customer.Id)
            .Include(a => a.Product)
            .Include(a => a.WorkflowStages)
            .OrderByDescending(a => a.CreatedAt)
            .Select(a => new
            {
                a.Id,
                ProductName = a.Product != null ? a.Product.Name : "",
                ProductCode = a.Product != null ? a.Product.Code : "",
                a.Status,
                a.CurrentStage,
                a.SlaDeadline,
                a.AiEligibilityScore,
                a.AiEligibilityReason,
                a.RejectionReason,
                a.SubmittedAt,
                a.ApprovedAt,
                a.RejectedAt,
                a.CreatedAt,
                WorkflowStages = a.WorkflowStages.OrderBy(s => s.StageOrder).Select(s => new
                {
                    s.StageName,
                    s.StageOrder,
                    s.Status,
                    s.StartedAt,
                    s.CompletedAt
                })
            })
            .ToListAsync(ct);

        return Ok(applications);
    }

    // GET /api/applications/{id}
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct = default)
    {
        var app = await db.Applications
            .Include(a => a.Product)
            .Include(a => a.WorkflowStages)
            .FirstOrDefaultAsync(a => a.Id == id, ct);

        if (app is null) return NotFound();
        return Ok(app);
    }

    // POST /api/applications — Create draft application
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateApplicationRequest req, CancellationToken ct = default)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);
        if (customer is null) return NotFound("Customer profile required");

        var product = await db.Products.FindAsync([req.ProductId], ct);
        if (product is null) return NotFound("Product not found");

        var application = new Application
        {
            CustomerId = customer.Id,
            ProductId = req.ProductId,
            FormData = req.FormData,
            AiEligibilityScore = req.AiEligibilityScore,
            AiEligibilityReason = req.AiEligibilityReason,
            Status = "draft",
            CurrentStage = "draft",
            SlaDeadline = DateTime.UtcNow.AddHours(product.SlaHours)
        };

        db.Applications.Add(application);
        await db.SaveChangesAsync(ct);

        logger.LogInformation("Application draft created {Id} for product {Product}", application.Id, product.Code);
        return CreatedAtAction(nameof(GetById), new { id = application.Id }, new { application.Id });
    }

    // POST /api/applications/{id}/submit — Submit application for review
    [HttpPost("{id:guid}/submit")]
    public async Task<IActionResult> Submit(Guid id, CancellationToken ct = default)
    {
        var application = await db.Applications
            .Include(a => a.Product)
            .Include(a => a.Customer)
            .FirstOrDefaultAsync(a => a.Id == id, ct);

        if (application is null) return NotFound();
        if (application.Status != "draft") return BadRequest("Application already submitted");

        application.Status = "submitted";
        application.CurrentStage = "Document Verification";
        application.SubmittedAt = DateTime.UtcNow;
        application.UpdatedAt = DateTime.UtcNow;

        var stages = new List<WorkflowStage>
        {
            new() { ApplicationId = id, StageName = "Document Verification", StageOrder = 1, Status = "in_progress", StartedAt = DateTime.UtcNow },
            new() { ApplicationId = id, StageName = "Risk & Credit Check",   StageOrder = 2, Status = "pending" },
            new() { ApplicationId = id, StageName = "Final Approval",        StageOrder = 3, Status = "pending" }
        };

        db.WorkflowStages.AddRange(stages);

        var productName = application.Product?.Name ?? "Banking Product";
        var notification = new Notification
        {
            CustomerId = application.CustomerId,
            Type = "application",
            Title = $"{productName} Application Submitted",
            Body = $"Your application for {productName} has entered Document Verification. Estimated SLA: {application.Product?.SlaHours ?? 48} hours."
        };
        db.Notifications.Add(notification);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "application",
            EntityId = application.Id,
            ActorId = ClerkUserId,
            ActorRole = "customer",
            Action = "application_submitted",
            NewValues = new Dictionary<string, object> { ["product"] = productName, ["status"] = "submitted" }
        });

        await db.SaveChangesAsync(ct);

        await pusher.PushApplicationStatusAsync(ClerkUserId, application.Id.ToString(), application.Status, application.CurrentStage);
        await pusher.PushNotificationAsync(ClerkUserId, notification.Title, notification.Body, notification.Type);

        if (application.Customer is not null)
        {
            await emailService.SendNotificationEmailAsync(
                application.Customer.Email,
                $"IncedoBank: {productName} Application Received",
                $"<h2>Application Submitted</h2><p>{notification.Body}</p>",
                ct);
        }

        logger.LogInformation("Application {Id} submitted by user {UserId}", id, ClerkUserId);
        return Ok(new { message = "Application submitted successfully", application.Status, application.CurrentStage });
    }

    // POST /api/applications/{id}/decision — Approve or Reject application (completes workflow & notifies in real time)
    [HttpPost("{id:guid}/decision")]
    public async Task<IActionResult> Decide(Guid id, [FromBody] ApplicationDecisionRequest req, CancellationToken ct = default)
    {
        var application = await db.Applications
            .Include(a => a.Product)
            .Include(a => a.Customer)
            .Include(a => a.WorkflowStages)
            .FirstOrDefaultAsync(a => a.Id == id, ct);

        if (application is null) return NotFound();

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
                ? "Submitted income/KYC criteria did not meet current product policy."
                : req.Reason;
        }

        var notification = new Notification
        {
            CustomerId = application.CustomerId,
            Type = "application",
            Title = approved ? $"{productName} Approved!" : $"{productName} Application Update",
            Body = approved
                ? $"Congratulations! Your {productName} application is approved. Download your official certificate from the Dashboard."
                : $"Your {productName} application was declined: {application.RejectionReason} Download the remediation report for next steps."
        };
        db.Notifications.Add(notification);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "application",
            EntityId = application.Id,
            ActorId = ClerkUserId,
            ActorRole = "reviewer",
            Action = approved ? "application_approved" : "application_rejected",
            NewValues = new Dictionary<string, object> { ["status"] = application.Status }
        });

        await db.SaveChangesAsync(ct);

        await pusher.PushApplicationStatusAsync(ClerkUserId, application.Id.ToString(), application.Status, application.CurrentStage);
        await pusher.PushNotificationAsync(ClerkUserId, notification.Title, notification.Body, notification.Type);

        if (application.Customer is not null)
        {
            await emailService.SendNotificationEmailAsync(
                application.Customer.Email,
                $"IncedoBank: {notification.Title}",
                $"<h2>{notification.Title}</h2><p>{notification.Body}</p>",
                ct);
        }

        return Ok(new { application.Id, application.Status, application.CurrentStage, application.RejectionReason });
    }

    // GET /api/applications/{id}/certificate — Download QuestPDF Approval Certificate or Rejection Report
    [HttpGet("{id:guid}/certificate")]
    public async Task<IActionResult> DownloadCertificate(Guid id, CancellationToken ct = default)
    {
        var application = await db.Applications
            .Include(a => a.Product)
            .Include(a => a.Customer)
            .ThenInclude(c => c!.Profile)
            .FirstOrDefaultAsync(a => a.Id == id, ct);

        if (application is null || application.Customer is null) return NotFound();
        if (application.Status is not ("approved" or "rejected"))
            return BadRequest("Certificates and decision reports are available after application review completes.");

        var pdfBytes = certificates.GenerateApplicationReport(application, application.Customer);
        var fileName = $"IncedoBank_{application.Product?.Code ?? "product"}_{application.Status}.pdf";
        return File(pdfBytes, "application/pdf", fileName);
    }
}

public record CreateApplicationRequest(
    Guid ProductId,
    Dictionary<string, object> FormData,
    int? AiEligibilityScore = null,
    string? AiEligibilityReason = null
);

public record ApplicationDecisionRequest(bool Approved, string? Reason = null);
